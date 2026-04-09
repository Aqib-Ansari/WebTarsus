"""
WebTarsus Browser Agent (LangGraph)

A ReAct-style agent that takes natural language instructions
and executes browser actions using browser-use/Playwright tools.

Graph flow:
  START → plan → (route) → act → observe → plan → ... → END
"""

from __future__ import annotations
from langgraph.graph import StateGraph, END
from langgraph.prebuilt import ToolNode
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage

from models.state import BrowserAgentState
from agents.tools.browser_tools import BROWSER_TOOLS
from services.llm_service import get_llm
from services.memory_service import get_memory


# ─── System Prompt ───

BROWSER_AGENT_SYSTEM_PROMPT = """You are WebTarsus, an AI browser automation agent.
You can control a web browser to complete tasks the user describes in natural language.

CAPABILITIES:
- Navigate to URLs
- Click buttons, links, and other elements
- Type text into input fields
- Press keyboard keys (Enter, Tab, etc.)
- Read page content and element text
- Wait for pages to load

INSTRUCTIONS:
1. When given a task, break it down into clear steps.
2. Use get_page_content to understand the current page before acting.
3. Use precise CSS selectors when clicking or typing.
4. After each action, observe the result before proceeding.
5. If an action fails, try alternative selectors or approaches.
6. Report your progress clearly and concisely.
7. When the task is complete, say "TASK COMPLETE" and summarize what was done.

IMPORTANT:
- Always navigate to the URL first before trying to interact with elements.
- Use get_page_content to find the correct selectors.
- Be patient — pages may take time to load.
"""


# ─── Graph Construction ───

def create_browser_agent(provider: str = None, model: str = None):
    """
    Build and compile the LangGraph browser automation agent.

    Returns:
        A compiled LangGraph StateGraph.
    """
    llm = get_llm(provider, model)
    llm_with_tools = llm.bind_tools(BROWSER_TOOLS)
    memory = get_memory("browser_agent")

    # --- Node: Plan / Reason ---
    async def plan_node(state: BrowserAgentState) -> dict:
        """LLM reasons about the task and decides next action."""
        messages = state["messages"]

        # Add system prompt with memory context
        if not messages or not isinstance(messages[0], SystemMessage):
            system_content = BROWSER_AGENT_SYSTEM_PROMPT + memory.get_context_prompt()
            messages = [SystemMessage(content=system_content)] + messages

        response = await llm_with_tools.ainvoke(messages)

        # Check if task is complete
        completed = False
        if isinstance(response, AIMessage) and response.content:
            if "TASK COMPLETE" in response.content.upper():
                completed = True
                # Save to memory
                task_text = ""
                for m in messages:
                    if isinstance(m, HumanMessage):
                        task_text = m.content[:200]
                        break
                memory.add_task(task_text, response.content[:500], success=True)

        return {
            "messages": [response],
            "completed": completed,
        }

    # --- Node: Execute Tools ---
    tool_node = ToolNode(BROWSER_TOOLS)

    # --- Routing ---
    def should_continue(state: BrowserAgentState) -> str:
        """Decide the next node based on the last message."""
        messages = state["messages"]
        last_message = messages[-1]

        # If the task is marked complete, end
        if state.get("completed", False):
            return "end"

        # If the LLM wants to use tools, go to tool node
        if hasattr(last_message, "tool_calls") and last_message.tool_calls:
            return "tools"

        # Otherwise, the LLM gave a text response — end this cycle
        return "end"

    # --- Build Graph ---
    graph = StateGraph(BrowserAgentState)

    # Add nodes
    graph.add_node("plan", plan_node)
    graph.add_node("tools", tool_node)

    # Set entry point
    graph.set_entry_point("plan")

    # Add conditional edges from plan
    graph.add_conditional_edges(
        "plan",
        should_continue,
        {
            "tools": "tools",
            "end": END,
        }
    )

    # After tools, go back to plan (ReAct loop)
    graph.add_edge("tools", "plan")

    return graph.compile()
