from datetime import datetime
import logging
import os

from cryptography.fernet import Fernet
from flask import Blueprint, jsonify, request

from auth import get_current_user, require_auth
from core.database import db
from core.models import Account, Category, PlaidItem, Profile, Transaction, User

plaid_bp = Blueprint("plaid", __name__)
logger = logging.getLogger(__name__)

try:
    from plaid_service import (
        create_link_token,
        exchange_public_token,
        fetch_plaid_accounts,
        remove_plaid_item,
        sync_transactions as plaid_sync_transactions,
        map_plaid_account_type,
        map_plaid_category,
    )

    PLAID_AVAILABLE = True
except ImportError:
    PLAID_AVAILABLE = False

_ENCRYPTION_KEY = os.environ.get("ENCRYPTION_KEY", "")
_fernet = Fernet(_ENCRYPTION_KEY.encode()) if _ENCRYPTION_KEY else None


def encrypt_value(value: str) -> str:
    if not _fernet:
        raise RuntimeError("ENCRYPTION_KEY not configured")
    return _fernet.encrypt(value.encode()).decode()


def decrypt_value(value: str) -> str:
    if not _fernet:
        raise RuntimeError("ENCRYPTION_KEY not configured")
    return _fernet.decrypt(value.encode()).decode()


def _get_or_create_category(profile_id, cat_info, tx_type):
    cat = Category.query.filter_by(profile_id=profile_id, name=cat_info["name"]).first()
    if not cat:
        cat = Category(
            profile_id=profile_id,
            name=cat_info["name"],
            type=tx_type,
            icon=cat_info["icon"],
            color=cat_info["color"],
            is_default=True,
        )
        db.session.add(cat)
        db.session.flush()
    return cat


def _import_plaid_transaction(profile_id, account_id, tx):
    plaid_tx_id = (
        tx.get("transaction_id")
        if isinstance(tx, dict)
        else getattr(tx, "transaction_id", None)
    )
    existing = Transaction.query.filter_by(plaid_transaction_id=plaid_tx_id).first()

    amount_raw = tx.get("amount") if isinstance(tx, dict) else getattr(tx, "amount", 0)
    tx_type = "income" if float(amount_raw) < 0 else "expense"
    amount = abs(float(amount_raw))

    pfc = (
        tx.get("personal_finance_category")
        if isinstance(tx, dict)
        else getattr(tx, "personal_finance_category", None)
    )
    cat_info = map_plaid_category(pfc, tx_type)
    category = _get_or_create_category(profile_id, cat_info, tx_type)

    date_val = tx.get("date") if isinstance(tx, dict) else getattr(tx, "date", None)
    if isinstance(date_val, str):
        from datetime import date as _date

        date_val = _date.fromisoformat(date_val)

    name = tx.get("name", "") if isinstance(tx, dict) else getattr(tx, "name", "")

    fields = tx if isinstance(tx, dict) else tx.to_dict()
    merchant = next((party for party in fields.get("counterparties") or []
                     if party.get("type") == "merchant"), {})
    merchant_name = fields.get("merchant_name") or merchant.get("name")
    website = fields.get("website") or merchant.get("website")
    logo_url = fields.get("logo_url") or merchant.get("logo_url")

    if existing:
        existing.merchant_website = website
        existing.merchant_name = merchant_name
        existing.merchant_logo_url = logo_url
        existing.amount = amount
        existing.type = tx_type
        existing.category = category.name
        existing.category_id = category.id
        existing.date = date_val
        existing.description = name
        return existing, False

    new_tx = Transaction(
        profile_id=profile_id,
        account_id=account_id,
        type=tx_type,
        amount=amount,
        category=category.name,
        category_id=category.id,
        description=name,
        merchant_website=website,
        merchant_name=merchant_name,
        merchant_logo_url=logo_url,
        date=date_val,
        plaid_transaction_id=plaid_tx_id,
    )
    db.session.add(new_tx)
    return new_tx, True


def apply_bank_balances(account, bank_account):
    data = bank_account if isinstance(bank_account, dict) else bank_account.to_dict()
    balances = data.get("balances") or {}
    if balances.get("current") is not None:
        account.balance = balances["current"]
    account.currency = balances.get("iso_currency_code") or account.currency or "USD"
    if account.type == "credit_card":
        account.credit_limit = balances.get("limit")
        account.available_credit = balances.get("available")


def _sync_transactions_for_item(item):
    access_token = decrypt_value(item.access_token_enc)
    cursor = item.cursor
    has_more = True
    total_added = 0

    while has_more:
        added, modified, removed, next_cursor, has_more = plaid_sync_transactions(
            access_token, cursor
        )
        cursor = next_cursor

        for tx in added:
            plaid_acct_id = (
                tx.get("account_id")
                if isinstance(tx, dict)
                else getattr(tx, "account_id", None)
            )
            account = Account.query.filter_by(plaid_account_id=plaid_acct_id).first()
            if not account:
                continue
            _, is_new = _import_plaid_transaction(item.profile_id, account.id, tx)
            if is_new:
                total_added += 1

        for tx in modified:
            plaid_acct_id = (
                tx.get("account_id")
                if isinstance(tx, dict)
                else getattr(tx, "account_id", None)
            )
            account = Account.query.filter_by(plaid_account_id=plaid_acct_id).first()
            if account:
                _import_plaid_transaction(item.profile_id, account.id, tx)

        for tx in removed:
            plaid_tx_id = (
                tx.get("transaction_id")
                if isinstance(tx, dict)
                else getattr(tx, "transaction_id", None)
            )
            existing = Transaction.query.filter_by(
                plaid_transaction_id=plaid_tx_id
            ).first()
            if existing:
                db.session.delete(existing)

    item.cursor = cursor
    item.last_synced_at = datetime.utcnow()
    db.session.commit()
    return total_added


@plaid_bp.route("/plaid/create-link-token", methods=["POST"])
@require_auth
def create_plaid_link_token():
    if not PLAID_AVAILABLE:
        return jsonify({"error": "Plaid not configured"}), 503
    user = get_current_user(User)
    try:
        link_token = create_link_token(user.id)
        return jsonify({"link_token": link_token}), 200
    except RuntimeError as e:
        logger.error(f"Plaid link token configuration error: {str(e)}")
        return jsonify({"error": str(e)}), 503
    except Exception as e:
        logger.error(f"Plaid link token error: {str(e)}")
        return jsonify({"error": "Failed to create Plaid link token"}), 500


@plaid_bp.route("/plaid/exchange-token", methods=["POST"])
@require_auth
def plaid_exchange_token():
    if not PLAID_AVAILABLE:
        return jsonify({"error": "Plaid not configured"}), 503
    user = get_current_user(User)
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400

    profile_id = data.get("profile_id")
    public_token = data.get("public_token")
    metadata = data.get("metadata", {})

    if not profile_id or not public_token:
        return jsonify({"error": "profile_id and public_token are required"}), 400

    profile = Profile.query.filter_by(id=profile_id, user_id=user.id).first()
    if not profile:
        return jsonify({"error": "Profile not found or access denied"}), 404

    try:
        access_token, item_id = exchange_public_token(public_token)
        existing_item = PlaidItem.query.filter_by(item_id=item_id).first()
        if existing_item:
            existing_item.access_token_enc = encrypt_value(access_token)
            existing_item.is_active = True
            item = existing_item
        else:
            institution_id = (
                metadata.get("institution", {}).get("institution_id")
                if metadata
                else None
            )
            institution_name = (
                metadata.get("institution", {}).get("name") if metadata else None
            )
            item = PlaidItem(
                user_id=user.id,
                profile_id=profile_id,
                access_token_enc=encrypt_value(access_token),
                item_id=item_id,
                institution_id=institution_id,
                institution_name=institution_name,
            )
            db.session.add(item)
            db.session.flush()
        plaid_accounts = fetch_plaid_accounts(access_token)
        accounts_synced = 0
        for pa in plaid_accounts:
            pa_id = (
                pa.get("account_id")
                if isinstance(pa, dict)
                else getattr(pa, "account_id", None)
            )
            pa_name = (
                pa.get("name")
                if isinstance(pa, dict)
                else getattr(pa, "name", "Account")
            )
            pa_type = (
                pa.get("type")
                if isinstance(pa, dict)
                else getattr(pa, "type", "depository")
            )
            pa_subtype = (
                pa.get("subtype")
                if isinstance(pa, dict)
                else getattr(pa, "subtype", None)
            )
            our_type, icon, color = map_plaid_account_type(
                str(pa_type), str(pa_subtype) if pa_subtype else None
            )

            existing_acct = Account.query.filter_by(plaid_account_id=pa_id).first()
            if existing_acct:
                existing_acct.type = our_type
                apply_bank_balances(existing_acct, pa)
                existing_acct.plaid_item_id = item.id
            else:
                new_acct = Account(
                    profile_id=profile_id,
                    name=pa_name,
                    type=our_type,
                    currency="USD",
                    icon=icon,
                    color=color,
                    plaid_account_id=pa_id,
                    plaid_item_id=item.id,
                )
                apply_bank_balances(new_acct, pa)
                db.session.add(new_acct)
            accounts_synced += 1

        db.session.commit()
        transactions_added = _sync_transactions_for_item(item)

        logger.info(
            f"Plaid item linked: {institution_name if not existing_item else item.institution_name}, "
            f"{accounts_synced} accounts, {transactions_added} transactions for profile {profile_id}"
        )
        return (
            jsonify(
                {
                    "item": item.to_dict(),
                    "accounts_synced": accounts_synced,
                    "transactions_added": transactions_added,
                }
            ),
            200,
        )
    except Exception as e:
        db.session.rollback()
        logger.error(f"Plaid exchange token error: {str(e)}")
        return jsonify({"error": "Failed to link bank account"}), 500


@plaid_bp.route("/profiles/<int:profile_id>/plaid/items", methods=["GET"])
@require_auth
def get_plaid_items(profile_id):
    user = get_current_user(User)
    profile = Profile.query.filter_by(id=profile_id, user_id=user.id).first()
    if not profile:
        return jsonify({"error": "Profile not found or access denied"}), 404
    items = PlaidItem.query.filter_by(profile_id=profile_id, is_active=True).all()
    return jsonify([item.to_dict() for item in items]), 200


@plaid_bp.route("/plaid/items/<int:item_id>/sync", methods=["POST"])
@require_auth
def sync_plaid_item(item_id):
    if not PLAID_AVAILABLE:
        return jsonify({"error": "Plaid not configured"}), 503
    user = get_current_user(User)
    item = (
        db.session.query(PlaidItem)
        .join(Profile)
        .filter(PlaidItem.id == item_id, Profile.user_id == user.id)
        .first()
    )
    if not item:
        return jsonify({"error": "Plaid item not found or access denied"}), 404
    try:
        linked = {a.plaid_account_id: a for a in Account.query.filter_by(plaid_item_id=item.id)}
        for bank_account in fetch_plaid_accounts(decrypt_value(item.access_token_enc)):
            data = bank_account if isinstance(bank_account, dict) else bank_account.to_dict()
            account = linked.get(data["account_id"])
            if account:
                apply_bank_balances(account, data)
        transactions_added = _sync_transactions_for_item(item)
        return (
            jsonify({"transactions_added": transactions_added, "item": item.to_dict()}),
            200,
        )
    except Exception as e:
        db.session.rollback()
        logger.error(f"Plaid sync error for item {item_id}: {str(e)}")
        return jsonify({"error": "Sync failed"}), 500


@plaid_bp.route("/plaid/items/<int:item_id>", methods=["DELETE"])
@require_auth
def disconnect_plaid_item(item_id):
    if not PLAID_AVAILABLE:
        return jsonify({"error": "Plaid not configured"}), 503
    user = get_current_user(User)
    item = (
        db.session.query(PlaidItem)
        .join(Profile)
        .filter(PlaidItem.id == item_id, Profile.user_id == user.id)
        .first()
    )
    if not item:
        return jsonify({"error": "Plaid item not found or access denied"}), 404
    try:
        access_token = decrypt_value(item.access_token_enc)
        try:
            remove_plaid_item(access_token)
        except Exception:
            pass  # Plaid side may already be removed; proceed with local cleanup
        Account.query.filter_by(plaid_item_id=item.id).update(
            {"plaid_account_id": None, "plaid_item_id": None}
        )
        item.is_active = False
        db.session.commit()
        logger.info(f"Plaid item {item_id} disconnected by user {user.id}")
        return jsonify({"message": "Bank account disconnected successfully"}), 200
    except Exception as e:
        db.session.rollback()
        logger.error(f"Plaid disconnect error: {str(e)}")
        return jsonify({"error": "Failed to disconnect bank account"}), 500
