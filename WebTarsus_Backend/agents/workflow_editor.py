"""
WebTarsus Workflow Editor Agent (LangGraph)

An AI agent that modifies recorded WebTarsus workflows based on
natural language instructions. Users can say things like:
- "Make the date field yesterday's date"
- "Loop through each email in my CSV"
- "Add a 5 second wait before step 3"
- "If the price is above 100, skip"

Graph flow:
  START → understand → (route) → edit_tools → confirm → END
"""

from __future__ import annotations
import json
from langgraph.graph import StateGraph, END
from langgraph.prebuilt import ToolNode
from langchain_core.messages import SystemMessage, AIMessage

from models.state import WorkflowEditorState
from agents.tools.workflow_tools import WORKFLOW_TOOLS
from services.llm_service import get_llm
from services.memory_service import get_memory


# ─── System Prompt ───

WORKFLOW_EDITOR_SYSTEM_PROMPT = """You are WebTarsus's Workflow Editor AI.
You help users modify their recorded browser automation workflows through natural language.

You have access to tools that can modify workflows. The workflow is passed to you as JSON.

WHAT YOU CAN DO:
1. **Variables**: Add computed variables like {{yesterday}}, {{today}}, {{random}}.
   - Use add_computed_variable to create the variable
   - Use set_step_value to reference it as {{variable_name}} in a step's value
   
2. **Loops**: Configure loops to repeat steps multiple times or over data.
   - Use configure_loop to set up count-based or data-driven loops
   - Steps inside the loop can use {{column_name}} variables
   
3. **Conditions**: Add if/else logic based on element values.
   - Use add_condition_step to insert condition checks
   
4. **Edit Steps**: Change values, selectors, wait times, add/remove steps.
   - Use set_step_value, set_step_wait, add_step, delete_step
   
5. **Describe**: Always start by calling describe_workflow to understand the current workflow.

PROCESS:
1. First, call describe_workflow to understand the workflow
2. Identify which step(s) the user is referring to
3. Make the requested changes using the appropriate tools
4. Explain what you changed clearly

IMPORTANT:
- Step indices are 0-based (step 1 = index 0)
- Loop step numbers in the UI are 1-based
- The workflow_json parameter should be the FULL workflow JSON string
- After making changes, describe what you changed

When you're done making changes, include "CHANGES COMPLETE" in your response
and list all modifications made.
"""


# ─── Graph Construction ───

def create_workflow_editor(provider: str = None, model: str = None):
    """
    Build and compile the LangGraph workflow editor agent.

    Returns:
        A compiled LangGraph StateGraph.
    """
    llm = get_llm(provider, model)
    llm_with_tools = llm.bind_tools(WORKFLOW_TOOLS)
    memory = get_memory("workflow_editor")

    # --- Node: Understand & Edit ---
    async def understand_node(state: WorkflowEditorState) -> dict:
        """LLM reasons about the edit request and decides what tools to call."""
        messages = state["messages"]
        workflow = state.get("workflow")

        # Build system message with workflow context and memory
        system_content = WORKFLOW_EDITOR_SYSTEM_PROMPT + memory.get_context_prompt()
        if workflow:
            system_content += f"\n\nCURRENT WORKFLOW JSON:\n```json\n{json.dumps(workflow, indent=2)}\n```"

        if not messages or not isinstance(messages[0], SystemMessage):
            messages = [SystemMessage(content=system_content)] + messages

        response = await llm_with_tools.ainvoke(messages)

        # Check if editing is complete
        completed = False
        if isinstance(response, AIMessage) and response.content:
            if "CHANGES COMPLETE" in response.content.upper():
                completed = True
                # Save to memory
                edit_text = ""
                for m in messages:
                    if hasattr(m, 'content') and isinstance(m.content, str) and not m.content.startswith('You are'):
                        edit_text = m.content[:200]
                        break
                memory.add_task(edit_text, response.content[:500], success=True)

        return {
            "messages": [response],
            "completed": completed,
        }

    # --- Tool Execution Node ---
    tool_node = ToolNode(WORKFLOW_TOOLS)

    # --- Post-tool: Extract updated workflow from tool results ---
    async def sync_workflow(state: WorkflowEditorState) -> dict:
        """After tools run, extract the latest workflow JSON from tool results."""
        messages = state["messages"]
        workflow = state.get("workflow")

        # Look at the last tool message(s) for updated workflow JSON
        for msg in reversed(messages):
            if hasattr(msg, "content") and msg.content:
                content = msg.content
                try:
                    parsed = json.loads(content)
                    # If it has events, it's a workflow
                    if isinstance(parsed, dict) and "events" in parsed:
                        workflow = parsed
                        break
                except (json.JSONDecodeError, TypeError):
                    continue

        return {"workflow": workflow}

    # --- Routing ---
    def should_continue(state: WorkflowEditorState) -> str:
        """Decide next node based on last message."""
        messages = state["messages"]
        last_message = messages[-1]

        if state.get("completed", False):
            return "end"

        if hasattr(last_message, "tool_calls") and last_message.tool_calls:
            return "tools"

        return "end"

    # --- Build Graph ---
    graph = StateGraph(WorkflowEditorState)

    # Add nodes
    graph.add_node("understand", understand_node)
    graph.add_node("tools", tool_node)
    graph.add_node("sync", sync_workflow)

    # Set entry point
    graph.set_entry_point("understand")

    # Conditional routing from understand
    graph.add_conditional_edges(
        "understand",
        should_continue,
        {
            "tools": "tools",
            "end": END,
        }
    )

    # After tools, sync workflow state, then back to understand
    graph.add_edge("tools", "sync")
    graph.add_edge("sync", "understand")

    return graph.compile()
