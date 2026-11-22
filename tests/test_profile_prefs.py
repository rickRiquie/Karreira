"""Testes da resolução de preferências do perfil (trilhas, níveis, migração)."""

from __future__ import annotations

import copy
import unittest

from job_agent.config import sanitize_profile
from job_agent.models import LEVELS
from job_agent.profile_prefs import apply_preference_defaults, resolve_preferences

OLD_EXCLUDE = ["pleno", "senior", "staff", "principal", "especialista", "tech lead", "estagio"]


class TestProfilePreferences(unittest.TestCase):
    def test_migrates_exclude_seniority(self) -> None:
        prefs = resolve_preferences({"exclude_seniority": OLD_EXCLUDE})
        self.assertEqual(prefs.target_levels, ("junior",))
        self.assertEqual(prefs.max_required_years, 2)

    def test_migration_keeps_levels_not_excluded(self) -> None:
        prefs = resolve_preferences({"exclude_seniority": ["senior", "estagio"]})
        self.assertEqual(prefs.target_levels, ("junior", "pleno", "lideranca"))

    def test_empty_target_levels_means_all(self) -> None:
        self.assertEqual(resolve_preferences({"target_levels": []}).target_levels, LEVELS)

    def test_no_level_keys_means_all(self) -> None:
        self.assertEqual(resolve_preferences({}).target_levels, LEVELS)

    def test_unknown_tracks_fall_back(self) -> None:
        self.assertEqual(resolve_preferences({"tracks": ["cobol-mainframe"]}).tracks, ("backend-node",))
        self.assertEqual(resolve_preferences(None).tracks, ("backend-node",))

    def test_default_max_years_from_highest_level(self) -> None:
        self.assertEqual(resolve_preferences({"target_levels": ["junior", "pleno"]}).max_required_years, 5)
        self.assertEqual(resolve_preferences({"target_levels": ["senior"]}).max_required_years, 0)
        self.assertEqual(
            resolve_preferences({"target_levels": ["senior"], "max_required_years": 8}).max_required_years, 8
        )

    def test_international_defaults_off(self) -> None:
        self.assertIs(resolve_preferences({}).allow_remote_international, False)
        self.assertIs(resolve_preferences({"allow_remote_international": True}).allow_remote_international, True)

    def test_other_defaults(self) -> None:
        prefs = resolve_preferences({"allowed_local_cities": ["Santos"], "allowed_local_states": ["SP"]})
        self.assertEqual(prefs.min_keyword_score, 25)
        self.assertTrue(prefs.allow_remote_brazil)
        self.assertTrue(prefs.accept_hybrid)
        self.assertTrue(prefs.accept_onsite)
        self.assertEqual(prefs.allowed_cities, ("Santos",))
        self.assertEqual(prefs.allowed_states, ("SP",))

    def test_sanitize_profile_keeps_new_fields(self) -> None:
        cleaned = sanitize_profile(
            {
                "name": "A",
                "target_role": "B",
                "preferences": {
                    "tracks": ["backend-node", "inexistente"],
                    "target_levels": ["junior", "mestre", "pleno"],
                    "allow_remote_international": 1,
                },
            }
        )
        prefs = cleaned["preferences"]
        self.assertEqual(prefs["tracks"], ["backend-node"])
        self.assertEqual(prefs["target_levels"], ["junior", "pleno"])
        self.assertIs(prefs["allow_remote_international"], True)

    def test_apply_defaults_does_not_mutate(self) -> None:
        profile = {"name": "A", "preferences": {"exclude_seniority": OLD_EXCLUDE}}
        original = copy.deepcopy(profile)
        filled = apply_preference_defaults(profile)
        self.assertEqual(profile, original)
        self.assertEqual(filled["preferences"]["tracks"], ["backend-node"])
        self.assertEqual(filled["preferences"]["target_levels"], ["junior"])
        self.assertIs(filled["preferences"]["allow_remote_international"], False)


if __name__ == "__main__":
    unittest.main()
