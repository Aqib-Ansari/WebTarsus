"""
LangGraph State Definitions
Defines the shared state that flows through the agent graph.
"""

from __future__ import annotations
from typing import Optional, Annotated
from typing_extensions import TypedDict
from langgraph.graph.message import add_messages


class BrowserAgentState(TypedDict):
    """State for the browser automation agent."""
    # Chat history (LangGraph manages appending via add_messages reducer)
    messages: Annotated[list, add_messages]

    # Current task from the user
    task: str

    # Browser state
    current_url: Optional[str]
    page_content: Optional[str]  # Simplified DOM / description
    screenshot_b64: Optional[str]

    # Agent plan
    plan: Optional[list[str]]
    current_step: int
    completed: bool
    error: Optional[str]


class WorkflowEditorState(TypedDict):
    """State for the workflow editing agent."""
    # Chat history
    messages: Annotated[list, add_messages]

    # The workflow being edited
    workflow: Optional[dict]

    # What the user wants to change
    edit_request: str

    # Status
    changes_made: Optional[list[str]]
    completed: bool
    error: Optional[str]
