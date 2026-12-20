"""The groomer agent gets its skill's text with a request that names it, so it looks up nothing first."""

import json
import re
import unittest
from pathlib import Path

APP = Path(__file__).parent.parent


class AgentTest(unittest.TestCase):
    def test_the_agent_maps_the_skill_where_the_dashboard_links_it(self):
        manifest = json.loads((APP / "app.json").read_text(encoding="utf-8"))
        agent = json.loads((APP / manifest["agents"][0]).read_text(encoding="utf-8"))
        linked = [f"skill://~/.kiro/crew/skills/{manifest['name']}/{Path(skill).name}/SKILL.md" for skill in manifest["skills"]]
        self.assertEqual(agent["resources"], linked)
        self.assertNotIn("skills", agent)  # the dashboard reads no such field

    def test_every_command_and_request_names_the_skill(self):
        manifest = json.loads((APP / "app.json").read_text(encoding="utf-8"))
        texts = [command["prompt"] for command in manifest["contributes"]["commands"]]
        texts.append((APP / "ui/src/chat.ts").read_text(encoding="utf-8"))
        for text in texts:
            self.assertRegex(text, re.escape("$zoom-backlog") + r"\b")

    def test_no_command_names_the_apps_own_agent(self):
        # The dashboard refuses such a command when its chats run on anything but Kiro or KAS, such as Claude.
        for command in json.loads((APP / "app.json").read_text(encoding="utf-8"))["contributes"]["commands"]:
            self.assertNotIn("agent", command)


if __name__ == "__main__":
    unittest.main()
