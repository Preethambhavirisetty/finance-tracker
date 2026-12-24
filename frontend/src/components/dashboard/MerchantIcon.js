import React, { useState } from 'react';
import { Banknote, Car, Film, Receipt, ShoppingBag, Utensils } from 'lucide-react';

import merchantDomains from './merchantDomains.json';

const merchantAliases = [
  ['netflix', /\bnetflix\b/i],
  ['walmart', /\b(wal[ -]?mart|wm supercenter)\b/i],
  ['amazon', /\b(amazon|amzn(?:mktp)?)\b/i],
  ['spotify', /\bspotify\b/i],
  ['uber', /\buber(?:eats)?\b/i],
  ['doordash', /\bdoordash\b/i],
  ['starbucks', /\bstarbucks\b/i],
  ['target', /\btarget\b/i],
  ['apple', /\bapple(?:\.com\/bill| store| music| tv)\b/i],
  ['paypal', /\bpaypal\b/i],
];

function websiteDomain(website) {
  if (!website) return null;
  try {
    const url = new URL(website.includes('://') ? website : `https://${website}`);
    return /^https?:$/.test(url.protocol) && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname)
      ? url.hostname : null;
  } catch {
    return null;
  }
}

function identify(transaction) {
  const label = transaction.merchant_name || transaction.description || transaction.category || '';
  const match = merchantAliases.find(([, pattern]) => pattern.test(label));
  const words = ' ' + label.toLowerCase().replace(/disney\+/g, 'disney plus').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const known = Object.keys(merchantDomains).find(name => words.includes(` ${name} `));
  return { match, known };
}

export function merchantName(transaction) {
  const { match, known } = identify(transaction);
  return transaction.merchant_name || match?.[0] || known || transaction.description?.trim() || 'Unidentified merchant';
}

export default function MerchantIcon({ transaction }) {
  const [failed, setFailed] = useState([]);
  const { match, known } = identify(transaction);
  const domain = websiteDomain(transaction.merchant_website) || merchantDomains[known];
  const supplied = transaction.merchant_logo_url;
  const sources = [
    /^https:\/\/plaid-(merchant|counterparty)-logos\.plaid\.com\//i.test(supplied) && supplied,
    match && `/merchants/${match[0]}.png`,
    domain && `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
  ];
  const source = sources.find(url => url && !failed.includes(url));
  const category = transaction.category || '';
  let Icon = Receipt;
  if (transaction.type === 'income') Icon = Banknote;
  else if (/food|dining|restaurant/i.test(category)) Icon = Utensils;
  else if (/shopping|merchandise|grocer/i.test(category)) Icon = ShoppingBag;
  else if (/entertainment|subscription/i.test(category)) Icon = Film;
  else if (/transport|travel/i.test(category)) Icon = Car;

  return <span className="merchant-tile">
    {source ? <img src={source} alt={transaction.merchant_name || match?.[0] || known || 'Merchant logo'}
      referrerPolicy="no-referrer" onError={() => setFailed(previous => [...previous, source])} />
      : <Icon size={20} aria-hidden="true" />}
  </span>;
}
