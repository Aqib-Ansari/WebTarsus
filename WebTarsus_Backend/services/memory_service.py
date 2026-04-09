"""
WebTarsus Agent Memory Service

Persistent memory for each agent type.
Stores past tasks, results, learnings, and key facts.
Memory is saved to disk as JSON and loaded on startup.

Each agent type has its own memory file:
  - memory/full_auto.json
  - memory/browser_agent.json
  - memory/workflow_editor.json
"""

from __future__ import annotations
import json
import os
import logging
from datetime import datetime
from typing import Optional

logger = logging.getLogger("WebTarsus.memory")

# Memory storage directory (relative to backend root)
MEMORY_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "memory")


class AgentMemory:
    """
    Persistent memory for an agent.
    
    Stores:
    - task_history: list of past tasks with results (last N)
    - learnings: things the agent learned (site selectors, tips, patterns)
    - facts: key facts about the user or environment
    """

    MAX_TASK_HISTORY = 20  # Keep last 20 tasks
    MAX_LEARNINGS = 50     # Keep last 50 learnings

    def __init__(self, agent_type: str):
        """
        Args:
            agent_type: One of 'full_auto', 'browser_agent', 'workflow_editor'
        """
        self.agent_type = agent_type
        self.filepath = os.path.join(MEMORY_DIR, f"{agent_type}.json")
        self.data = {
            "task_history": [],
            "learnings": [],
            "facts": {},
        }
        self._load()

    def _load(self):
        """Load memory from disk."""
        try:
            if os.path.exists(self.filepath):
                with open(self.filepath, "r", encoding="utf-8") as f:
                    self.data = json.load(f)
                logger.info(f"📚 Loaded memory for {self.agent_type}: "
                           f"{len(self.data.get('task_history', []))} tasks, "
                           f"{len(self.data.get('learnings', []))} learnings")
        except Exception as e:
            logger.warning(f"⚠️ Could not load memory for {self.agent_type}: {e}")

    def _save(self):
        """Save memory to disk."""
        try:
            os.makedirs(MEMORY_DIR, exist_ok=True)
            with open(self.filepath, "w", encoding="utf-8") as f:
                json.dump(self.data, f, indent=2, ensure_ascii=False)
        except Exception as e:
            logger.warning(f"⚠️ Could not save memory for {self.agent_type}: {e}")

    def add_task(self, task: str, result: str, success: bool = True):
        """
        Record a completed task.
        
        Args:
            task: The task description
            result: What happened / final result
            success: Whether the task succeeded
        """
        entry = {
            "task": task,
            "result": result[:500],  # Truncate long results
            "success": success,
            "timestamp": datetime.now().isoformat(),
        }
        self.data.setdefault("task_history", []).append(entry)

        # Trim to max
        if len(self.data["task_history"]) > self.MAX_TASK_HISTORY:
            self.data["task_history"] = self.data["task_history"][-self.MAX_TASK_HISTORY:]

        self._save()
        logger.info(f"📝 Saved task to memory: \"{task[:80]}\" (success={success})")

    def add_learning(self, learning: str):
        """
        Record something the agent learned.
        e.g. "Flipkart search box selector is input[name='q']"
        """
        # Avoid duplicates
        existing = self.data.setdefault("learnings", [])
        if learning not in existing:
            existing.append(learning)

            # Trim to max
            if len(existing) > self.MAX_LEARNINGS:
                self.data["learnings"] = existing[-self.MAX_LEARNINGS:]

            self._save()
            logger.info(f"💡 New learning: \"{learning[:80]}\"")

    def set_fact(self, key: str, value: str):
        """
        Store a key fact about the user or environment.
        e.g. set_fact("preferred_browser", "Chrome")
        """
        self.data.setdefault("facts", {})[key] = value
        self._save()

    def get_context_prompt(self) -> str:
        """
        Generate a memory context string to inject into the agent's prompt.
        Returns a concise summary of past experience.
        """
        parts = []

        # Recent tasks (last 5)
        tasks = self.data.get("task_history", [])
        if tasks:
            recent = tasks[-5:]
            task_lines = []
            for t in recent:
                status = "✅" if t.get("success") else "❌"
                task_lines.append(f"  {status} {t['task'][:100]}")
            parts.append("RECENT TASKS:\n" + "\n".join(task_lines))

        # Learnings
        learnings = self.data.get("learnings", [])
        if learnings:
            recent_learnings = learnings[-10:]  # Last 10
            parts.append("THINGS I'VE LEARNED:\n" + "\n".join(f"  • {l}" for l in recent_learnings))

        # Facts
        facts = self.data.get("facts", {})
        if facts:
            fact_lines = [f"  {k}: {v}" for k, v in facts.items()]
            parts.append("KEY FACTS:\n" + "\n".join(fact_lines))

        if not parts:
            return ""

        return "\n\n--- MEMORY (from past sessions) ---\n" + "\n\n".join(parts) + "\n--- END MEMORY ---\n"

    def clear(self):
        """Clear all memory."""
        self.data = {"task_history": [], "learnings": [], "facts": {}}
        self._save()
        logger.info(f"🗑️ Cleared memory for {self.agent_type}")


# ─── Singleton Instances ───

_memories: dict[str, AgentMemory] = {}


def get_memory(agent_type: str) -> AgentMemory:
    """Get the memory instance for an agent type (singleton)."""
    if agent_type not in _memories:
        _memories[agent_type] = AgentMemory(agent_type)
    return _memories[agent_type]
