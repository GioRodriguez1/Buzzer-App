from __future__ import annotations

import base64
import binascii
from datetime import datetime

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

# ---------------------------------------------------------------------------
# Embedded image shape, shared by config.options[].image, config.image
# (click_region) and prompt_image: {data: <raw base64 str>, contentType: <mime>}.
# `data` is never a `data:` URI — contentType is the only place the MIME type
# lives, so there's no second, URI-embedded copy that could disagree with it.
# ---------------------------------------------------------------------------

_ALLOWED_IMAGE_CONTENT_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}
_MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
# Base64 encodes 3 bytes as 4 characters, so a string longer than this can never decode to
# <= _MAX_IMAGE_BYTES — reject it on that cheap length check before spending a large allocation
# on a b64decode call just to learn the same thing. (The real, exact check stays below; this is
# only an early-exit upper bound, not a replacement for it.)
_MAX_IMAGE_BASE64_CHARS = ((_MAX_IMAGE_BYTES + 2) // 3) * 4


def _validate_image_dict(image: object, label: str) -> None:
    if not isinstance(image, dict):
        raise ValueError(f"{label} must be an object with 'data' and 'contentType'")
    data = image.get("data")
    content_type = image.get("contentType")
    if not isinstance(data, str) or not data:
        raise ValueError(f"{label}.data must be a non-empty base64 string")
    if content_type not in _ALLOWED_IMAGE_CONTENT_TYPES:
        raise ValueError(
            f"{label}.contentType must be one of {sorted(_ALLOWED_IMAGE_CONTENT_TYPES)}"
        )
    if len(data) > _MAX_IMAGE_BASE64_CHARS:
        raise ValueError(
            f"{label} exceeds the maximum size of {_MAX_IMAGE_BYTES} bytes"
        )
    try:
        decoded_length = len(base64.b64decode(data, validate=True))
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"{label}.data is not valid base64") from exc
    if decoded_length > _MAX_IMAGE_BYTES:
        raise ValueError(
            f"{label} exceeds the maximum size of {_MAX_IMAGE_BYTES} bytes"
        )


# ---------------------------------------------------------------------------
# Courses
# ---------------------------------------------------------------------------


class CourseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(..., min_length=1, max_length=255)
    semester: str = Field(..., min_length=1, max_length=50)


class CourseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(None, min_length=1, max_length=255)
    semester: str | None = Field(None, min_length=1, max_length=50)


class CourseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    semester: str
    created_at: datetime


# ---------------------------------------------------------------------------
# Roster
# ---------------------------------------------------------------------------


class RosterEntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    course_id: int
    netid: str
    full_name: str
    email: str
    is_active: bool
    imported_at: datetime


class RosterUploadResult(BaseModel):
    imported: int
    updated: int
    deactivated: int
    errors: list[str]


class RosterEntryPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool | None = None
    netid: str | None = Field(None, min_length=1, max_length=100)
    full_name: str | None = Field(None, min_length=1, max_length=255)
    email: EmailStr | None = None


class RosterRowIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    netid: str = Field(..., min_length=1, max_length=100)
    full_name: str = Field(..., min_length=1, max_length=255)
    email: str = Field(..., min_length=1, max_length=255)


class RosterImportPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: list[RosterRowIn] = Field(..., min_length=1)


# ---------------------------------------------------------------------------
# Games
# ---------------------------------------------------------------------------


class GameCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(..., min_length=1, max_length=255)
    description: str = Field("", max_length=5000)
    max_players: int = Field(150, ge=1, le=500)
    course_id: int


class GameUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(None, min_length=1, max_length=255)
    description: str | None = Field(None, max_length=5000)
    max_players: int | None = Field(None, ge=1, le=500)
    course_id: int | None = None


class GameResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    description: str
    max_players: int
    course_id: int
    created_at: datetime


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------


class QuestionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: str = Field(
        ...,
        pattern="^(multiple_choice|true_false|fill_in_the_blank|multi_select|click_region|numeric_estimate)$",
    )
    grading_type: str = Field(..., pattern="^(ACCURACY|COMPLETENESS)$")
    prompt: str = Field(..., min_length=1, max_length=2000)
    prompt_image: dict | None = None
    config: dict = Field(default_factory=dict)
    answer_data: dict = Field(default_factory=dict)
    time_limit_seconds: int = Field(30, ge=2, le=300)
    points_value: float = Field(1.0, ge=0, le=100000)
    order_index: int | None = Field(None, ge=0)

    @model_validator(mode="after")
    def validate_structure(self, info: ValidationInfo) -> QuestionCreate:
        if self.prompt_image is not None:
            _validate_image_dict(self.prompt_image, "prompt_image")
        if self.type in ("multiple_choice", "multi_select"):
            opts = self.config.get("options")
            if not isinstance(opts, list) or len(opts) < 2:
                raise ValueError(
                    f"{self.type} config must have 'options' list with at least 2 items"
                )
            for i, item in enumerate(opts):
                if not isinstance(item, dict) or "type" not in item:
                    raise ValueError(f"options[{i}] must have a 'type' field")
                if item["type"] == "text":
                    if not isinstance(item.get("value"), str) or not item["value"]:
                        raise ValueError(
                            f"options[{i}] of type 'text' must have a non-empty 'value'"
                        )
                elif item["type"] == "image":
                    _validate_image_dict(item, f"options[{i}]")
                else:
                    raise ValueError(f"options[{i}].type must be 'text' or 'image'")
        if self.type == "multiple_choice":
            opts = self.config.get("options")
            if self.grading_type == "ACCURACY":
                pts = self.answer_data.get("answer_points")
                if not isinstance(pts, list) or len(pts) != len(opts):
                    raise ValueError(
                        "ACCURACY multiple_choice answer_data must have 'answer_points' list matching options length"
                    )
                if any(not isinstance(p, (int, float)) or p < 0 for p in pts):
                    raise ValueError(
                        "answer_points values must be non-negative numbers"
                    )
        if self.type == "true_false" and self.grading_type == "ACCURACY":
            pts = self.answer_data.get("answer_points")
            if not isinstance(pts, dict) or set(pts.keys()) != {"true", "false"}:
                raise ValueError(
                    "ACCURACY true_false answer_data must have 'answer_points' with 'true' and 'false' keys"
                )
        if self.type == "fill_in_the_blank" and self.grading_type == "ACCURACY":
            answers = self.answer_data.get("acceptedAnswers")
            if not isinstance(answers, list) or len(answers) == 0:
                raise ValueError(
                    "ACCURACY fill_in_the_blank answer_data must have 'acceptedAnswers' list with at least one item"
                )
            if any(not isinstance(a, str) or not a.strip() for a in answers):
                raise ValueError("acceptedAnswers entries must be non-empty strings")
            pts = self.answer_data.get("answerPoints")
            if not isinstance(pts, list) or len(pts) != len(answers):
                raise ValueError(
                    "ACCURACY fill_in_the_blank answer_data must have 'answerPoints' list matching acceptedAnswers length"
                )
            if any(not isinstance(p, (int, float)) or p < 0 for p in pts):
                raise ValueError("answerPoints values must be non-negative numbers")
            edit_dist = self.answer_data.get("editDistance", 0)
            if not isinstance(edit_dist, int) or edit_dist < 0:
                raise ValueError("editDistance must be a non-negative integer")
        if self.type == "multi_select":
            opts = self.config.get("options")
            if self.grading_type == "ACCURACY":
                pts = self.answer_data.get("answer_points")
                if not isinstance(pts, list) or len(pts) != len(opts):
                    raise ValueError(
                        "ACCURACY multi_select answer_data must have 'answer_points' list matching options length"
                    )
                if any(not isinstance(p, (int, float)) for p in pts):
                    raise ValueError("answer_points values must be numbers")
        if self.type == "click_region":
            image = self.config.get("image")
            legacy_url = self.config.get("imageUrl")
            importing = bool((info.context or {}).get("import"))
            if image is not None:
                _validate_image_dict(image, "config.image")
            elif importing and isinstance(legacy_url, str) and legacy_url.strip():
                pass  # legacy v1 sample_games.json question — no image yet, import anyway
            else:
                raise ValueError(
                    "click_region config must have an 'image' object with 'data' and 'contentType'"
                )
            if self.grading_type == "ACCURACY":
                target = self.answer_data.get("target")
                if not isinstance(target, dict):
                    raise ValueError(
                        "ACCURACY click_region answer_data must have a 'target' object"
                    )
                tx, ty = target.get("x"), target.get("y")
                if (
                    not isinstance(tx, (int, float))
                    or not isinstance(ty, (int, float))
                    or not (0 <= tx <= 1)
                    or not (0 <= ty <= 1)
                ):
                    raise ValueError("target.x and target.y must be numbers in [0, 1]")
                full_r = self.answer_data.get("fullCreditRadius")
                partial_r = self.answer_data.get("partialCreditRadius")
                ratio = self.answer_data.get("partialCreditRatio")
                if not isinstance(full_r, (int, float)) or full_r <= 0:
                    raise ValueError("fullCreditRadius must be a positive number")
                if not isinstance(partial_r, (int, float)) or partial_r < full_r:
                    raise ValueError(
                        "partialCreditRadius must be a number >= fullCreditRadius"
                    )
                if not isinstance(ratio, (int, float)) or not (0 <= ratio <= 1):
                    raise ValueError("partialCreditRatio must be a number in [0, 1]")
        if self.type == "numeric_estimate" and self.grading_type == "ACCURACY":
            correct_value = self.answer_data.get("correctValue")
            full_t = self.answer_data.get("fullCreditTolerance")
            partial_t = self.answer_data.get("partialCreditTolerance")
            ratio = self.answer_data.get("partialCreditRatio")
            if not isinstance(correct_value, (int, float)):
                raise ValueError("correctValue must be a number")
            if (
                not isinstance(full_t, (int, float))
                or not isinstance(partial_t, (int, float))
                or not (0 <= full_t <= partial_t)
            ):
                raise ValueError(
                    "fullCreditTolerance and partialCreditTolerance must be numbers "
                    "with 0 <= fullCreditTolerance <= partialCreditTolerance"
                )
            if not isinstance(ratio, (int, float)) or not (0 <= ratio <= 1):
                raise ValueError("partialCreditRatio must be a number in [0, 1]")
        return self


class QuestionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: str | None = Field(
        None,
        pattern="^(multiple_choice|true_false|fill_in_the_blank|multi_select|click_region|numeric_estimate)$",
    )
    grading_type: str | None = Field(None, pattern="^(ACCURACY|COMPLETENESS)$")
    prompt: str | None = Field(None, min_length=1, max_length=2000)
    prompt_image: dict | None = None
    config: dict | None = None
    answer_data: dict | None = None
    time_limit_seconds: int | None = Field(None, ge=2, le=300)
    points_value: float | None = Field(None, ge=0, le=100000)
    order_index: int | None = Field(None, ge=0)


class QuestionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    game_id: int
    type: str
    grading_type: str
    prompt: str
    prompt_image: dict | None
    config: dict
    answer_data: dict
    time_limit_seconds: int
    points_value: float
    order_index: int
    created_at: datetime


class QuestionReorder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    order: list[int] = Field(..., min_length=1)


# ---------------------------------------------------------------------------
# Users (local accounts)
# ---------------------------------------------------------------------------


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(..., min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_-]+$")
    display_name: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=8, max_length=72)
    email: EmailStr | None = None

    @field_validator("username")
    @classmethod
    def lower_username(cls, v: str) -> str:
        return v.lower()


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str | None = Field(
        None, min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_-]+$"
    )
    display_name: str | None = Field(None, min_length=1, max_length=255)
    email: EmailStr | None = None
    password: str | None = Field(None, min_length=8, max_length=72)
    role: str | None = Field(None, pattern="^(USER|ADMIN)$")

    @field_validator("username")
    @classmethod
    def lower_username(cls, v: str | None) -> str | None:
        return v.lower() if v is not None else None


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    username: str | None
    netid: str | None
    display_name: str | None
    email: str | None
    role: str
    created_at: datetime
    last_login: datetime | None


# ---------------------------------------------------------------------------
# Access management
# ---------------------------------------------------------------------------


class CourseAccessGrant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    course_id: int
    role: str = Field(..., pattern="^(HOST|PLAYER)$")


class GameAccessGrant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    game_id: int


class UserWithAccessResponse(UserResponse):
    course_access: list[dict]
    game_access: list[int]


# ---------------------------------------------------------------------------
# Sessions (admin view)
# ---------------------------------------------------------------------------


class AdminSessionItem(BaseModel):
    model_config = ConfigDict(from_attributes=False)
    session_id: str
    room_code: str
    status: str
    game_id: int
    game_title: str
    course_id: int
    course_name: str
    course_semester: str
    host_display_name: str | None
    created_at: datetime
    completed_at: datetime | None
    player_count: int
