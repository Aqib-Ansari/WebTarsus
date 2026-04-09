"""
Workflow Edit Tools
LangChain tools for modifying recorded WebTarsus workflows.
Used by the Workflow Editor agent to add variables, loops, conditions, etc.
"""

from __future__ import annotations
import json
import copy
from datetime import datetime, timedelta
from typing import Optional
from langchain_core.tools import tool


@tool
def add_computed_variable(
    workflow_json: str,
    var_name: str,
    var_type: str,
    offset: int = 0,
    date_format: str = "YYYY-MM-DD"
) -> str:
    """Add a computed variable to a workflow.
    
    Args:
        workflow_json: The workflow as a JSON string.
        var_name: Name of the variable (e.g., 'yesterday').
        var_type: Type of variable: 'date', 'random_number', 'random_string'.
        offset: For date type, number of days offset from today (e.g., -1 for yesterday).
        date_format: For date type, the output format (e.g., 'DD/MM/YYYY', 'YYYY-MM-DD').
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)

    if "computedVariables" not in workflow or workflow["computedVariables"] is None:
        workflow["computedVariables"] = {}

    workflow["computedVariables"][var_name] = {
        "type": var_type,
        "offset": offset,
        "format": date_format,
    }

    return json.dumps(workflow)


@tool
def set_step_value(workflow_json: str, step_index: int, new_value: str) -> str:
    """Set the value of a specific step in the workflow.
    
    Use this to change what gets typed into an input field,
    or to set it to a variable like {{yesterday}} or {{email}}.
    
    Args:
        workflow_json: The workflow as a JSON string.
        step_index: 0-based index of the step to modify.
        new_value: The new value (can include {{variable}} placeholders).
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])

    if 0 <= step_index < len(events):
        events[step_index]["value"] = new_value
        return json.dumps(workflow)
    else:
        return json.dumps({"error": f"Step index {step_index} out of range (0-{len(events) - 1})"})


@tool
def set_step_wait(workflow_json: str, step_index: int, wait_ms: int) -> str:
    """Set the wait-before time for a specific step.
    
    Args:
        workflow_json: The workflow as a JSON string.
        step_index: 0-based index of the step.
        wait_ms: Milliseconds to wait before executing this step.
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])

    if 0 <= step_index < len(events):
        events[step_index]["waitBefore"] = wait_ms
        return json.dumps(workflow)
    else:
        return json.dumps({"error": f"Step index {step_index} out of range"})


@tool
def configure_loop(
    workflow_json: str,
    start_step: int,
    end_step: int,
    loop_type: str = "count",
    count: int = 1,
    data_source: str = "manual",
    columns: str = "",
    data_json: str = "[]"
) -> str:
    """Configure a loop on the workflow.
    
    Args:
        workflow_json: The workflow as a JSON string.
        start_step: 1-based start step number for the loop.
        end_step: 1-based end step number for the loop.
        loop_type: 'count' for fixed iterations or 'list' for data-driven.
        count: Number of iterations (for count type).
        data_source: 'manual' or 'csv'.
        columns: Comma-separated variable names (e.g., 'email,name,phone').
        data_json: JSON array of data rows for list type.
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)

    column_list = [c.strip() for c in columns.split(",") if c.strip()] if columns else []
    data = json.loads(data_json) if data_json else []

    workflow["loop"] = {
        "enabled": True,
        "startStep": start_step,
        "endStep": end_step,
        "type": loop_type,
        "count": count,
        "dataSource": data_source,
        "columns": column_list,
        "data": data,
    }

    return json.dumps(workflow)


@tool
def add_condition_step(
    workflow_json: str,
    insert_at: int,
    selector: str,
    property_name: str,
    operator: str,
    compare_value: str
) -> str:
    """Add an if/else condition step to the workflow.
    
    This inserts a condition step that checks an element's property
    and can skip subsequent steps based on the result.
    
    Args:
        workflow_json: The workflow as a JSON string.
        insert_at: 0-based index where to insert the condition.
        selector: CSS selector of the element to check.
        property_name: Property to check ('textContent', 'value', 'innerText').
        operator: Comparison operator ('equals', 'contains', 'greaterThan', 'lessThan', 'notEquals').
        compare_value: Value to compare against.
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])

    condition_event = {
        "type": "condition",
        "check": {
            "selector": selector,
            "property": property_name,
            "operator": operator,
            "value": compare_value,
        },
        "ifTrue": [],
        "ifFalse": [],
        "timestamp": int(datetime.now().timestamp() * 1000),
    }

    events.insert(insert_at, condition_event)
    return json.dumps(workflow)


@tool
def delete_step(workflow_json: str, step_index: int) -> str:
    """Delete a step from the workflow.
    
    Args:
        workflow_json: The workflow as a JSON string.
        step_index: 0-based index of the step to delete.
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])

    if 0 <= step_index < len(events):
        removed = events.pop(step_index)
        return json.dumps(workflow)
    else:
        return json.dumps({"error": f"Step index {step_index} out of range"})


@tool
def add_step(
    workflow_json: str,
    insert_at: int,
    step_type: str,
    selector: str = "",
    value: str = "",
    url: str = "",
    key: str = "",
    wait_before: int = 0,
    comment: str = ""
) -> str:
    """Add a new step to the workflow at the specified position.
    
    Args:
        workflow_json: The workflow as a JSON string.
        insert_at: 0-based index where to insert (-1 = end).
        step_type: Type: 'click', 'change', 'navigate', 'keypress'.
        selector: CSS selector (for click, change, keypress).
        value: Value to type (for change).
        url: URL (for navigate).
        key: Key name (for keypress, e.g., 'Enter').
        wait_before: Milliseconds to wait before this step.
        comment: Optional comment/note.
    
    Returns:
        Updated workflow JSON string.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])

    new_step = {
        "type": step_type,
        "timestamp": int(datetime.now().timestamp() * 1000),
    }

    if selector:
        new_step["selector"] = selector
    if value:
        new_step["value"] = value
    if url:
        new_step["url"] = url
    if key:
        new_step["key"] = key
    if wait_before > 0:
        new_step["waitBefore"] = wait_before
    if comment:
        new_step["comment"] = comment

    if insert_at < 0 or insert_at >= len(events):
        events.append(new_step)
    else:
        events.insert(insert_at, new_step)

    return json.dumps(workflow)


@tool
def describe_workflow(workflow_json: str) -> str:
    """Get a human-readable description of all steps in the workflow.
    
    Use this first to understand the workflow before making changes.
    
    Args:
        workflow_json: The workflow as a JSON string.
    
    Returns:
        A text description of every step.
    """
    workflow = json.loads(workflow_json)
    events = workflow.get("events", [])
    name = workflow.get("name", "Unnamed")
    start_url = workflow.get("startUrl", "unknown")
    loop = workflow.get("loop", {})

    lines = [
        f"Workflow: {name}",
        f"Start URL: {start_url}",
        f"Total steps: {len(events)}",
        f"Loop: {'enabled' if loop.get('enabled') else 'disabled'}",
        "",
        "Steps:",
    ]

    for i, event in enumerate(events):
        step_type = event.get("type", "?")
        line = f"  [{i}] {step_type.upper()}"

        if step_type == "click":
            line += f" on {event.get('selector', '?')}"
        elif step_type == "change":
            line += f" on {event.get('selector', '?')} → value: \"{event.get('value', '')}\""
        elif step_type == "navigate":
            line += f" → {event.get('url', '?')}"
        elif step_type == "keypress":
            line += f" key={event.get('key', '?')} on {event.get('selector', '?')}"

        if event.get("waitBefore"):
            line += f" (wait {event['waitBefore']}ms)"
        if event.get("comment"):
            line += f" -- {event['comment']}"

        lines.append(line)

    if loop.get("enabled"):
        lines.extend([
            "",
            f"Loop: steps {loop.get('startStep', '?')}-{loop.get('endStep', '?')}",
            f"  Type: {loop.get('type', '?')}",
            f"  Count: {loop.get('count', '?')}",
            f"  Columns: {', '.join(loop.get('columns', []))}",
            f"  Data rows: {len(loop.get('data', []))}",
        ])

    computed = workflow.get("computedVariables", {})
    if computed:
        lines.extend(["", "Computed Variables:"])
        for name, cfg in computed.items():
            lines.append(f"  {{{{{name}}}}} = {cfg}")

    return "\n".join(lines)


# All tools available to the workflow editor agent
WORKFLOW_TOOLS = [
    describe_workflow,
    set_step_value,
    set_step_wait,
    add_computed_variable,
    configure_loop,
    add_condition_step,
    delete_step,
    add_step,
]
