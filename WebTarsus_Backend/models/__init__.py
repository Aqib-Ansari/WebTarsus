"""
Pydantic models for the WebTarsus AI backend.
Defines chat messages, workflow structures, and LangGraph state.
"""

from __future__ import annotations
from typing import Optional, Any
from pydantic import BaseModel, Field
from enum import Enum


# ─── Chat Models ───

class ChatRole(str, Enum):
    USER = "user"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class ChatMessage(BaseModel):
    """A single chat message."""
    role: ChatRole
    content: str
    metadata: Optional[dict[str, Any]] = None


class ChatRequest(BaseModel):
    """Incoming chat request from the extension."""
    message: str
    workflow_id: Optional[str] = None  # If editing a specific workflow
    workflow: Optional[dict[str, Any]] = None  # Full workflow object for editing


class ChatResponse(BaseModel):
    """Chat response streamed back to the extension."""
    type: str = "message"  # message | thinking | action | error | workflow_update
    content: str
    workflow: Optional[dict[str, Any]] = None  # Modified workflow (if editing)


# ─── Workflow / Automation Models ───

class EventType(str, Enum):
    CLICK = "click"
    CHANGE = "change"
    KEYPRESS = "keypress"
    NAVIGATE = "navigate"
    CONDITION = "condition"
    WAIT = "wait"


class AutomationEvent(BaseModel):
    """A single step/event in a workflow."""
    type: EventType
    selector: Optional[str] = None
    value: Optional[str] = None
    url: Optional[str] = None
    key: Optional[str] = None
    key_code: Optional[int] = Field(None, alias="keyCode")
    timestamp: Optional[int] = None
    wait_before: Optional[int] = Field(0, alias="waitBefore")
    wait_timeout: Optional[int] = Field(10000, alias="waitTimeout")
    comment: Optional[str] = None

    class Config:
        populate_by_name = True


class LoopConfig(BaseModel):
    """Loop configuration for a workflow."""
    enabled: bool = False
    start_step: int = Field(1, alias="startStep")
    end_step: int = Field(1, alias="endStep")
    type: str = "count"  # count | list
    count: int = 1
    data_source: str = Field("manual", alias="dataSource")
    columns: list[str] = []
    data: list[dict[str, str]] = []

    class Config:
        populate_by_name = True


class ComputedVariable(BaseModel):
    """A computed variable (e.g., yesterday's date)."""
    type: str  # date | function | random
    offset: Optional[int] = None  # For date type
    format: Optional[str] = None  # For date type
    fn: Optional[str] = None  # For function type


class Automation(BaseModel):
    """A complete workflow/automation."""
    id: str
    name: str
    events: list[dict[str, Any]] = []
    start_url: Optional[str] = Field(None, alias="startUrl")
    date: Optional[str] = None
    loop: Optional[dict[str, Any]] = None
    computed_variables: Optional[dict[str, dict[str, Any]]] = Field(
        None, alias="computedVariables"
    )

    class Config:
        populate_by_name = True
