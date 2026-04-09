"""
WebTarsus AI Backend — Main Server

FastAPI server with:
- WebSocket endpoint for streaming chat with the AI browser agent
- REST endpoints for workflow CRUD and editing
- CORS support for Chrome extension communication
"""

from __future__ import annotations
import json
import asyncio
import traceback
import logging
from typing import Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from langchain_core.messages import HumanMessage, AIMessage

from config import config
from models import ChatRequest, ChatResponse
from agents.browser_agent import create_browser_agent
from agents.workflow_editor import create_workflow_editor
from agents.full_agent import run_full_agent_streaming
from agents.tools.browser_tools import get_session

# ─── App Setup ───

app = FastAPI(
    title="WebTarsus AI Backend",
    description="AI-powered browser automation agent backend",
    version="1.0.0",
)

# CORS: Allow Chrome extension to connect
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Extension runs on chrome-extension:// protocol
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Logging Setup ───

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s │ %(name)-20s │ %(levelname)-7s │ %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("WebTarsus.server")

# Active task cancellation flags (per WebSocket connection id)
_active_tasks: dict[int, bool] = {}  # connection_id -> running


# ─── Health Check ───

@app.get("/")
async def health():
    return {"status": "ok", "service": "WebTarsus AI Backend", "version": "1.0.0"}


@app.get("/health")
async def health_check():
    return {"status": "ok"}


# ─── WebSocket: Chat with Browser Agent ───

@app.websocket("/ws/chat")
async def websocket_chat(websocket: WebSocket):
    """
    WebSocket endpoint for real-time chat with the AI browser agent.

    Messages from client:
        {"type": "browser_task", "message": "Go to google and search for cats"}
        {"type": "full_auto", "message": "Go to amazon, search headphones, sort by price"}
        {"type": "edit_workflow", "message": "Make the date yesterday", "workflow": {...}}

    Messages to client:
        {"type": "thinking", "content": "Planning steps..."}
        {"type": "action", "content": "Navigating to google.com..."}
        {"type": "message", "content": "Done! I searched for cats on Google."}
        {"type": "workflow_update", "content": "Modified step 3", "workflow": {...}}
        {"type": "error", "content": "Something went wrong"}
    """
    await websocket.accept()
    conn_id = id(websocket)
    _active_tasks[conn_id] = False
    logger.info(f"🔌 WebSocket client connected (id={conn_id})")

    try:
        while True:
            # Receive message from client
            raw = await websocket.receive_text()
            data = json.loads(raw)

            msg_type = data.get("type", "browser_task")
            message = data.get("message", "")
            workflow = data.get("workflow", None)

            # Handle stop request
            if msg_type == "stop_task":
                _active_tasks[conn_id] = False
                logger.info(f"🛑 Task stopped by user (id={conn_id})")
                await send_ws(websocket, "message", "⏹️ Task stopped.")
                continue

            # Ignore stale action_result messages (arrive after task already finished)
            if msg_type == "action_result":
                logger.info("📨 Ignoring stale action_result (no active task)")
                continue

            logger.info(f"📨 Received: type={msg_type}, message={message[:100]}")

            if msg_type == "browser_task":
                _active_tasks[conn_id] = True
                await handle_browser_task(websocket, message)
                _active_tasks[conn_id] = False
            elif msg_type == "full_auto":
                _active_tasks[conn_id] = True
                await handle_full_automation(websocket, message, conn_id)
                _active_tasks[conn_id] = False
            elif msg_type == "edit_workflow":
                _active_tasks[conn_id] = True
                await handle_edit_workflow(websocket, message, workflow)
                _active_tasks[conn_id] = False
            else:
                await send_ws(websocket, "error", f"Unknown message type: {msg_type}")

    except WebSocketDisconnect:
        logger.info(f"🔌 WebSocket client disconnected (id={conn_id})")
        _active_tasks.pop(conn_id, None)
    except Exception as e:
        logger.error(f"❌ WebSocket error: {e}")
        traceback.print_exc()
        _active_tasks.pop(conn_id, None)
        try:
            await send_ws(websocket, "error", str(e))
        except Exception:
            pass


async def handle_browser_task(websocket: WebSocket, task: str):
    """Process a natural language browser task."""
    await send_ws(websocket, "thinking", f"Understanding your request: \"{task}\"")

    try:
        agent = create_browser_agent()

        # Initial state
        initial_state = {
            "messages": [HumanMessage(content=task)],
            "task": task,
            "current_url": None,
            "page_content": None,
            "screenshot_b64": None,
            "plan": None,
            "current_step": 0,
            "completed": False,
            "error": None,
        }

        # Stream the agent execution
        async for event in agent.astream(initial_state, stream_mode="values"):
            messages = event.get("messages", [])
            if messages:
                last_msg = messages[-1]

                # AI message with content = agent thinking/reporting
                if isinstance(last_msg, AIMessage) and last_msg.content:
                    if last_msg.tool_calls:
                        # Agent is calling a tool
                        for tc in last_msg.tool_calls:
                            tool_desc = f"🔧 Calling: {tc['name']}({json.dumps(tc['args'], default=str)[:200]})"
                            await send_ws(websocket, "action", tool_desc)
                    else:
                        # Agent is reporting/thinking
                        await send_ws(websocket, "message", last_msg.content)

        await send_ws(websocket, "message", "✅ Task finished.")

    except Exception as e:
        traceback.print_exc()
        await send_ws(websocket, "error", f"Agent error: {str(e)}")


async def handle_edit_workflow(websocket: WebSocket, edit_request: str, workflow: dict):
    """Process a workflow edit request using the Workflow Editor agent."""
    if not workflow:
        await send_ws(websocket, "error", "No workflow provided for editing.")
        return

    await send_ws(websocket, "thinking", f"Analyzing workflow for edit: \"{edit_request}\"")

    try:
        editor = create_workflow_editor()

        # Build the user message with context
        user_message = (
            f"User request: {edit_request}\n\n"
            f"Workflow JSON:\n{json.dumps(workflow)}"
        )

        initial_state = {
            "messages": [HumanMessage(content=user_message)],
            "workflow": workflow,
            "edit_request": edit_request,
            "changes_made": [],
            "completed": False,
            "error": None,
        }

        # Stream agent execution
        final_workflow = workflow
        async for event in editor.astream(initial_state, stream_mode="values"):
            messages = event.get("messages", [])

            # Track workflow updates
            if event.get("workflow"):
                final_workflow = event["workflow"]

            if messages:
                last_msg = messages[-1]
                if isinstance(last_msg, AIMessage) and last_msg.content:
                    if last_msg.tool_calls:
                        for tc in last_msg.tool_calls:
                            tool_desc = f"✏️ Editing: {tc['name']}"
                            await send_ws(websocket, "action", tool_desc)
                    else:
                        await send_ws(websocket, "message", last_msg.content)

        # Send the final modified workflow
        await send_ws(
            websocket, "workflow_update",
            "Workflow updated successfully.",
            workflow=final_workflow,
        )

    except Exception as e:
        traceback.print_exc()
        await send_ws(websocket, "error", f"Editor error: {str(e)}")


async def handle_full_automation(websocket: WebSocket, task: str, conn_id: int = 0):
    """
    Process a full AI automation task via the Chrome extension.

    Flow:
      1. AI plans next action
      2. Backend sends action to extension: {"type": "execute_action", "action": {...}}
      3. Extension executes and sends back: {"type": "action_result", "result": {...}}
      4. AI sees the result and plans the next action
      5. Repeat until done or stopped
    """
    from agents.extension_agent import ExtensionControlledAgent

    try:
        agent = ExtensionControlledAgent(task)
        await send_ws(websocket, "thinking", f'🧠 Planning: "{task}"')
        logger.info(f"🚀 Full automation started: \"{task}\"")

        # Start with get_page_info to understand current context
        last_result = None

        while not agent.completed:
            # Check if task was cancelled
            if not _active_tasks.get(conn_id, False):
                logger.info("🛑 Task cancelled by user.")
                await send_ws(websocket, "message", "⏹️ Task was stopped.")
                break

            # Ask AI to plan next action
            plan = await agent.plan_next_action(last_result)

            if plan["type"] == "action":
                action = plan["action"]
                await send_ws(websocket, "action", plan["content"])

                # Send action to extension for execution
                await websocket.send_text(json.dumps({
                    "type": "execute_action",
                    "action": action,
                }))

                # Wait for the extension to send back the result
                raw_result = await websocket.receive_text()
                result_data = json.loads(raw_result)

                if result_data.get("type") == "action_result":
                    last_result = result_data.get("result", {})
                    # Pass screenshot through if available
                    screenshot = result_data.get("screenshot")
                    if screenshot:
                        last_result["screenshot"] = screenshot
                else:
                    # Unexpected message, treat as user message
                    last_result = {"success": True, "result": f"User: {result_data.get('message', '')}"}

            elif plan["type"] == "complete":
                await send_ws(websocket, "message", plan["content"])
                break

            elif plan["type"] == "message":
                await send_ws(websocket, "message", plan["content"])
                break

            elif plan["type"] == "error":
                await send_ws(websocket, "error", plan["content"])
                agent.save_failure(plan["content"])
                break

    except WebSocketDisconnect:
        logger.info("🔌 Client disconnected during full automation")
    except Exception as e:
        logger.error(f"❌ Full automation error: {e}")
        traceback.print_exc()
        try:
            # Save failure to memory
            from services.memory_service import get_memory
            get_memory("full_auto").add_task(task, f"FAILED: {str(e)[:300]}", success=False)
        except Exception:
            pass
        await send_ws(websocket, "error", f"Full automation error: {str(e)}")


# ─── REST Endpoints ───

class BrowserTaskRequest(BaseModel):
    task: str
    provider: Optional[str] = None
    model: Optional[str] = None


class WorkflowEditRequest(BaseModel):
    workflow: dict
    edit_request: str
    provider: Optional[str] = None
    model: Optional[str] = None


@app.post("/api/browser/task")
async def run_browser_task(request: BrowserTaskRequest):
    """
    Run a browser task from natural language (non-streaming).
    For simple tasks where real-time updates aren't needed.
    """
    try:
        agent = create_browser_agent(request.provider, request.model)

        initial_state = {
            "messages": [HumanMessage(content=request.task)],
            "task": request.task,
            "current_url": None,
            "page_content": None,
            "screenshot_b64": None,
            "plan": None,
            "current_step": 0,
            "completed": False,
            "error": None,
        }

        result = await agent.ainvoke(initial_state)

        # Extract final message
        messages = result.get("messages", [])
        final_content = ""
        for msg in reversed(messages):
            if isinstance(msg, AIMessage) and msg.content:
                final_content = msg.content
                break

        return {
            "status": "success",
            "result": final_content,
            "completed": result.get("completed", False),
        }

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/browser/full-auto")
async def run_full_automation(request: BrowserTaskRequest):
    """
    Run a full AI automation task (non-streaming).
    Uses browser-use's native Agent for autonomous browser control.
    Works in the user's Chrome profile.
    """
    from agents.full_agent import run_full_agent
    try:
        result = await run_full_agent(
            task=request.task,
            provider=request.provider,
            model=request.model,
        )
        return {"status": "success", "result": result}
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/workflow/edit")
async def edit_workflow(request: WorkflowEditRequest):
    """
    Edit a workflow using AI (non-streaming).
    Receives a workflow + edit instructions, returns modified workflow.
    """
    try:
        editor = create_workflow_editor(request.provider, request.model)

        user_message = (
            f"User request: {request.edit_request}\n\n"
            f"Workflow JSON:\n{json.dumps(request.workflow)}"
        )

        initial_state = {
            "messages": [HumanMessage(content=user_message)],
            "workflow": request.workflow,
            "edit_request": request.edit_request,
            "changes_made": [],
            "completed": False,
            "error": None,
        }

        result = await editor.ainvoke(initial_state)

        # Extract final message
        messages = result.get("messages", [])
        final_content = ""
        for msg in reversed(messages):
            if isinstance(msg, AIMessage) and msg.content:
                final_content = msg.content
                break

        return {
            "status": "success",
            "message": final_content,
            "workflow": result.get("workflow", request.workflow),
        }

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/workflow/describe")
async def describe_workflow(request: dict):
    """Describe a workflow in human-readable format."""
    from agents.tools.workflow_tools import describe_workflow as desc_tool
    try:
        result = desc_tool.invoke({"workflow_json": json.dumps(request)})
        return {"status": "success", "description": result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── WebSocket Helper ───

async def send_ws(
    websocket: WebSocket,
    msg_type: str,
    content: str,
    workflow: dict = None,
):
    """Send a structured message over WebSocket."""
    message = {"type": msg_type, "content": content}
    if workflow is not None:
        message["workflow"] = workflow
    await websocket.send_text(json.dumps(message, default=str))


# ─── Shutdown ───

@app.on_event("shutdown")
async def shutdown():
    """Clean up browser session on shutdown."""
    session = get_session()
    await session.close()
    logger.info("🧹 Browser session closed.")


# ─── Entry Point ───

if __name__ == "__main__":
    import uvicorn

    print("=" * 50)
    print("  🧊 WebTarsus AI Backend")
    print(f"  🌐 http://{config.HOST}:{config.PORT}")
    print(f"  🤖 LLM: {config.DEFAULT_LLM_PROVIDER} / {config.GEMINI_MODEL if config.DEFAULT_LLM_PROVIDER == 'gemini' else config.OPENAI_MODEL}")
    print("=" * 50)

    uvicorn.run(
        "main:app",
        host=config.HOST,
        port=config.PORT,
        reload=True,
    )
