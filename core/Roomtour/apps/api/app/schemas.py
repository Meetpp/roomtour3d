"""Request and response shapes of sign-in and invitations."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

from app.account_rules import check_city, check_country, check_password, international_phone
from app.models import OrgStatus, Role


def Text(maximum: int):
    """One line of text. No control characters: the database refuses a NUL byte."""
    return Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            min_length=1,
            max_length=maximum,
            pattern=r"^[^\x00-\x1f\x7f]*$",
        ),
    ]


Email = Annotated[EmailStr, Field(max_length=254), AfterValidator(str.lower)]
NewPassword = Annotated[
    str, StringConstraints(min_length=8, max_length=128), AfterValidator(check_password)
]

# Text with more lines, for example a reason.
Note = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00-\x09\x0b\x0c\x0e-\x1f\x7f]*$"
    ),
]
BusinessKind = Literal["builder", "agency", "studio"]
ProjectCount = Literal["1", "2-5", "6+"]
# The version of the privacy policy that the person ticked. app/policy.py refuses an old or a missing one.
PolicyVersion = Annotated[str, StringConstraints(max_length=20)] | None


class Input(BaseModel):
    """Base of every request body. Unknown fields are refused (SECURITY.md)."""

    model_config = ConfigDict(extra="forbid")


class BusinessIn(Input):
    name: Text(150)
    kind: BusinessKind
    project_count: ProjectCount
    has_architect: bool
    country: Annotated[str, StringConstraints(max_length=2), AfterValidator(check_country)]
    city: Annotated[Text(100), AfterValidator(check_city)]
    phone: Text(30)

    @model_validator(mode="after")
    def save_the_phone_with_its_country_code(self):
        self.phone = international_phone(self.phone, self.country)
        return self


class SignupIn(Input):
    account_type: Literal["individual", "business"]
    name: Text(100)
    email: Email
    password: NewPassword
    business: BusinessIn | None = None
    policy_version: PolicyVersion = None

    @model_validator(mode="after")
    def business_details_match_the_account(self):
        if self.account_type == "business" and self.business is None:
            raise ValueError("Enter the business details.")
        if self.account_type == "individual" and self.business is not None:
            raise ValueError("An individual account has no business.")
        return self


class LoginIn(Input):
    email: Email
    password: Annotated[str, StringConstraints(max_length=128)]


class CodeNeeded(BaseModel):
    """The password is correct, and we sent a code by email. The code comes next."""

    status: Literal["code_needed"] = "code_needed"


class TwoFactorSetting(BaseModel):
    """Two-step sign-in for every account."""

    on: bool


class CodeIn(Input):
    code: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]


class PasswordIn(Input):
    password: Annotated[str, StringConstraints(max_length=128)]


class CheckEmail(BaseModel):
    """The answer to a sign-up while EMAIL_CONFIRMATION is on: the same for each address."""

    status: Literal["check_email"] = "check_email"


class ConfirmEmailIn(Input):
    """The link alone is not enough: see confirm_email in routers/passwords.py."""

    token: Annotated[str, StringConstraints(max_length=64)]
    password: Annotated[str, StringConstraints(max_length=128)]


class ProfileIn(Input):
    name: Text(100)


class ChangePasswordIn(Input):
    current_password: Annotated[str, StringConstraints(max_length=128)]
    password: NewPassword


class DecisionIn(Input):
    reason: Note


class ForgotPasswordIn(Input):
    email: Email


class ResetPasswordIn(Input):
    """The token travels in the body, as with an invitation."""

    # A token has 43 characters.
    token: Annotated[str, StringConstraints(max_length=64)]
    password: NewPassword


class OrganizationOut(BaseModel):
    id: str
    name: str
    status: OrgStatus
    reason: str | None = None  # Why Room Tour 3D refused the business.


class Me(BaseModel):
    id: str
    name: str
    email: str
    role: Role
    organization: OrganizationOut | None
    # An agent can have more than one. `organization` is then the first one.
    organizations: list[OrganizationOut]


class BusinessOut(OrganizationOut):
    # The first four are empty for a business from before these questions.
    kind: BusinessKind | None
    project_count: ProjectCount | None
    has_architect: bool | None
    country: str | None
    city: str
    phone: str
    owner_name: str
    owner_email: str
    created_at: datetime


class InviteIn(Input):
    name: Text(100)
    email: Email
    role: Role


class InviteCreated(BaseModel):
    id: str
    token: str
    role: Role
    expires_at: datetime
    email_sent: bool  # False: the person who invites must send the link.


InvitationStatus = Literal["pending", "accepted", "expired", "revoked", "replaced"]


class InvitationOut(BaseModel):
    """One row of the history. It never has the token."""

    id: str
    name: str | None
    email: str | None
    role: Role
    status: InvitationStatus
    invited_by_name: str
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None
    revoked_at: datetime | None
    revoked_by_name: str | None
    can_revoke: bool
    can_renew: bool


class InviteToken(Input):
    """The token travels in the body: a server log keeps every address."""

    # An invite token has 43 characters.
    token: Annotated[str, StringConstraints(max_length=64)]


class InviteInfo(BaseModel):
    organization_name: str
    role: Role
    name: str | None
    email: str | None
    invited_by_name: str
    expires_at: datetime
    has_account: bool  # The person signs in and joins, instead of making an account.


class AcceptIn(InviteToken):
    name: Text(100)
    email: Email
    password: NewPassword
    policy_version: PolicyVersion = None
