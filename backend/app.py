import os
from flask import Flask, jsonify
from flask_cors import CORS

# Import core modules
from core.config import Config
from core.database import db, init_db

# Import routes
from routes import api_bp

# Import utilities
from utils.errors import register_error_handlers


def create_app(config=None):
    """
    Application factory pattern for creating Flask app.
    
    Args:
        config: Optional Config instance (uses default if not provided)
    
    Returns:
        Flask application instance
    """
    app = Flask(__name__)
    
    # Load configuration
    if config is None:
        config = Config()
    
    # Apply configuration to Flask app
    app.config.from_object(config)
    if config.FLASK_ENV == "production" and config.SECRET_KEY == "your-secret-key-change-in-production":
        raise RuntimeError("SECRET_KEY must be configured in production")
    
    # Configure logging
    logger = config.configure_logging()
    app.logger = logger
    
    # Initialize CORS
    CORS(
        app,
        supports_credentials=True,
        origins=config.CORS_ORIGINS,
        allow_headers=['Content-Type', 'Authorization'],
        expose_headers=['Content-Type'],
        methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
    )
    
    # Initialize database
    init_db(app)
    
    # Register routes
    app.register_blueprint(api_bp)
    
    # Register error handlers
    register_error_handlers(app)
    
    # Root endpoint
    @app.route('/', methods=['GET'])
    def root():
        return jsonify({
            'message': 'Finance Tracker API',
            'status': 'running',
            'version': '2.0.0',
            'endpoints': {
                'health': '/api/health',
                'api_base': '/api',
                'docs': '/api/docs'
            }
        }), 200
    
    @app.after_request
    def add_security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if os.environ.get("FLASK_ENV") == "production":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        return response

    return app


# Create app instance
app = create_app()

with app.app_context():
    try:
        db.create_all()
        app.logger.info("Database tables created successfully")
    except Exception as e:
        app.logger.info(f"Database initialization: {str(e)}")
    from sqlalchemy import text as _text

    _col_migrations = [
        "ALTER TABLE accounts ADD COLUMN credit_limit FLOAT",
        "ALTER TABLE accounts ADD COLUMN available_credit FLOAT",
        "ALTER TABLE accounts ADD COLUMN plaid_account_id VARCHAR(255)",
        "ALTER TABLE accounts ADD COLUMN plaid_item_id INTEGER",
        "ALTER TABLE transactions ADD COLUMN merchant_website TEXT",
        "ALTER TABLE transactions ADD COLUMN merchant_name TEXT",
        "ALTER TABLE transactions ADD COLUMN merchant_logo_url TEXT",
        "ALTER TABLE transactions ADD COLUMN plaid_transaction_id VARCHAR(255)",
    ]
    for _sql in _col_migrations:
        try:
            db.session.execute(_text(_sql))
            db.session.commit()
        except Exception:
            db.session.rollback()



def main():
    """Main entry point for running the application."""
    config = Config()

    
    port = config.PORT
    debug = config.DEBUG
    
    app.run(debug=debug, host='0.0.0.0', port=port)


if __name__ == '__main__':
    main()
