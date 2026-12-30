"""Settings read from the environment or a .env file."""

from typing import Literal

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        extra="ignore",
        # "DATABASE_URL=" in .env means "not set", not an empty value.
        env_ignore_empty=True,
        # A wrong setting must not print the other values, such as a key, in the log.
        hide_input_in_errors=True,
    )

    # "production" turns off the API docs, turns on HSTS and refuses "*" below.
    app_env: Literal["development", "production"] = "development"
    # Comma separated list of origins that may call this API.
    cors_origins: str = "http://localhost:3000"
    # Comma separated list of host names this API answers to, without the port.
    allowed_hosts: str = "localhost,127.0.0.1"
    api_port: int = 8000
    # Opens the builder screens until sign-in is ready. Empty means closed.
    builder_key: str = ""
    # Email of the member who gets the leads of the sample homes, until homes have an owner.
    sample_homes_owner: str = ""
    # Nominatim refuses requests without a name of the app.
    service_user_agent: str = "floor-plan-demo/0.1"

    # More than the 50 MB of a plan file, because the form around the file needs some space.
    max_body_mb: int = 55
    # For each IP address, over all endpoints together.
    rate_limit: str = "1200/minute"
    # For each IP address, over all costly endpoints together (upload, AI).
    rate_limit_costly: str = "60/minute"
    # For each IP address, over login, sign-up and invite links together.
    rate_limit_sign_in: str = "200/minute"

    # Address of the web app, for links that the API makes.
    frontend_base_url: str = "http://localhost:3000"

    # False: the app sends no email, not even to the mail catcher. EMAIL_CONFIRMATION is then off too.
    email_enabled: bool = False

    # Email. The defaults are the mail catcher (npm run mail:up): it shows each email in a web
    # page and sends nothing. With a user, app/mailer.py always uses TLS:
    # from the start on port 465, and STARTTLS on every other port.
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_user: str = ""
    smtp_password: SecretStr | None = None
    email_from: str = "Room Tour 3D <no-reply@twinnest.homes>"

    # True: a new account starts only after the person opens a link in our email. Turn it on only
    # with a real mail server above. With the mail catcher, nobody could sign up.
    email_confirmation: bool = False

    # SecretStr hides the value in logs. Read it with .get_secret_value().
    # Give these to the S3 client yourself: boto3 does not read our .env.
    # With no keys, boto3 uses the IAM role of the server.
    aws_access_key_id: SecretStr | None = None
    aws_secret_access_key: SecretStr | None = None
    aws_region: str = "ap-south-1"
    s3_bucket_name: str | None = None
    # Used only when there is no bucket or no key, for work on a laptop. Git ignores it.
    files_dir: str = "data/files"

    # Locks the AI keys that the Room Tour 3D admin saves on the page "Plan reading". The API keys
    # themselves are never in .env. Empty: the page cannot save a key.
    ai_keys_secret: SecretStr | None = None

    database_url: SecretStr = SecretStr("postgresql+psycopg://postgres:root@localhost:5432/postgres")

    # Razorpay in test mode (F22). Only a key that starts with "rzp_test_" is used.
    razorpay_key_id: str = ""
    razorpay_key_secret: SecretStr | None = None
    # Not the key secret: the one that you type when you add the webhook at Razorpay.
    razorpay_webhook_secret: SecretStr | None = None

    session_days: int = 7
    # Always true in production, see below.
    cookie_secure: bool = False
    admin_email: str = ""
    admin_password: str = ""
    # The sample people of app/sample_data.py sign in with this.
    sample_password: str = ""

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: SecretStr) -> SecretStr:
        # AWS and most tools give "postgresql://". SQLAlchemy needs the driver name.
        return SecretStr(url.get_secret_value().replace("postgresql://", "postgresql+psycopg://", 1))

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @property
    def allowed_host_list(self) -> list[str]:
        # Only the name counts, so "https://a.example/" also works.
        return [host.split("://")[-1].split("/")[0] for host in _split(self.allowed_hosts)]

    @model_validator(mode="after")
    def no_confirmation_without_email(self) -> "Settings":
        # Without the email, nobody can open the link, so no new account could start.
        if not self.email_enabled:
            self.email_confirmation = False
        return self

    @model_validator(mode="after")
    def refuse_unsafe_values_in_production(self) -> "Settings":
        if self.is_production and "*" in self.cors_origin_list + self.allowed_host_list:
            raise ValueError('CORS_ORIGINS and ALLOWED_HOSTS must not contain "*" in production')
        if self.is_production and ":change-me@" in self.database_url.get_secret_value():
            raise ValueError("Set a real POSTGRES_PASSWORD in production")
        if self.is_production:
            # The sign-in cookie must never travel without HTTPS.
            self.cookie_secure = True
        return self


settings = Settings()
