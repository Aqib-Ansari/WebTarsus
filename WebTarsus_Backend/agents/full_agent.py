"""
WebTarsus Full AI Automation Agent

Uses browser-use's native Agent class for fully autonomous browser control.
This is the most powerful mode — the Agent:
  1. Sees the page (DOM + optional screenshot)
  2. Plans the next action using the LLM
  3. Executes the action via Playwright
  4. Observes the result
  5. Repeats until the task is done

Works in the user's Chrome profile (cookies, logins preserved).
"""

from __future__ import annotations
import asyncio
from typing import AsyncGenerator, Optional

from config import config


async def run_full_agent(
    task: str,
    on_step: callable = None,
    provider: str = None,
    model: str = None,
    max_steps: int = 50,
) -> str:
    """
    Run a fully autonomous browser-use Agent on the given task.

    Args:
        task: Natural language task description.
        on_step: Async callback called with (step_info: dict) after each step.
                 step_info has keys: step, action, result, done
        provider: LLM provider override ("gemini" or "openai").
        model: Model name override.
        max_steps: Maximum number of agent steps before stopping.

    Returns:
        Final result string from the agent.
    """
    from browser_use import Agent, Browser
    from browser_use.browser.profile import BrowserProfile
    from services.llm_service import get_llm

    # Get the LLM
    llm = get_llm(provider, model)

    # Configure browser with user's Chrome profile
    profile = BrowserProfile(
        user_data_dir=config.CHROME_USER_DATA_DIR,
    )

    browser = Browser(
        headless=config.HEADLESS,
        browser_profile=profile,
        disable_security=True,
    )

    try:
        # Create the browser-use Agent
        agent = Agent(
            task=task,
            llm=llm,
            browser=browser,
            max_actions_per_step=5,
        )

        # Run the agent
        result = await agent.run(max_steps=max_steps)

        # Extract final result
        final_result = result.final_result() if hasattr(result, 'final_result') else str(result)

        if on_step:
            await on_step({
                "step": "complete",
                "action": "Task finished",
                "result": final_result,
                "done": True,
            })

        return final_result

    except Exception as e:
        error_msg = f"Agent error: {str(e)}"
        if on_step:
            await on_step({
                "step": "error",
                "action": "Error occurred",
                "result": error_msg,
                "done": True,
            })
        raise

    finally:
        await browser.close()


async def run_full_agent_streaming(
    task: str,
    provider: str = None,
    model: str = None,
    max_steps: int = 50,
) -> AsyncGenerator[dict, None]:
    """
    Run a fully autonomous browser-use Agent and yield step updates.

    Yields:
        dict with keys: type, content
        Types: thinking, action, message, error
    """
    from browser_use import Agent, Browser
    from browser_use.browser.profile import BrowserProfile
    from services.llm_service import get_llm

    llm = get_llm(provider, model)

    profile = BrowserProfile(
        user_data_dir=config.CHROME_USER_DATA_DIR,
    )

    browser = Browser(
        headless=config.HEADLESS,
        browser_profile=profile,
        disable_security=True,
    )

    try:
        yield {"type": "thinking", "content": f"🧠 Starting full AI automation: \"{task}\""}

        agent = Agent(
            task=task,
            llm=llm,
            browser=browser,
            max_actions_per_step=5,
        )

        yield {"type": "action", "content": "🌐 Browser opened with your Chrome profile. Starting automation..."}

        # Run the agent
        result = await agent.run(max_steps=max_steps)

        # Extract history for step-by-step report
        if hasattr(result, 'history') and result.history:
            for i, step in enumerate(result.history):
                action_desc = str(step) if step else f"Step {i + 1}"
                yield {"type": "action", "content": f"Step {i + 1}: {action_desc[:200]}"}

        # Final result
        final_result = result.final_result() if hasattr(result, 'final_result') else str(result)
        yield {"type": "message", "content": f"✅ Task complete!\n\n{final_result}"}

    except Exception as e:
        yield {"type": "error", "content": f"❌ Agent error: {str(e)}"}

    finally:
        await browser.close()
