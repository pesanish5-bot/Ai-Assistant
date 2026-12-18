"""V2 end of turn: which transcripts sound finished (voice/turn_end.py)."""

from __future__ import annotations

import unittest

from voice.turn_end import FINISHED, UNFINISHED, UNSURE, classify


class TurnEndTests(unittest.TestCase):
    def test_unfinished_endings_in_english_hindi_and_bengali(self) -> None:
        for text in (
            "I was thinking about the exam and",
            "I was thinking about the exam and...",
            "I couldn't sleep because",
            "So I went to the",
            "The thing I wanted to ask is",
            "Tell me, I mean",
            "I went there, um",
            "So the plan is,",
            "मैं सोच रहा था मतलब",
            "कल मैं बाज़ार गया और",
            "उसने कहा कि",
            "mujhe lagta hai ki",
            "kal main gaya aur",
            "আমি ভাবছিলাম মানে",
            "আজকে অফিসে গেলাম কিন্তু",
            "ami bhabchilam mane",
            "میں سوچ رہا تھا کہ",
        ):
            with self.subTest(text=text):
                self.assertEqual(classify(text), UNFINISHED)

    def test_finished_sentences_questions_and_hand_offs(self) -> None:
        for text in (
            "What's the weather like today?",
            "Thank you.",
            "Turn the lights on.",
            "I think so.",
            "Okay then.",
            "That's what it is.",
            "I don't like that.",
            "And?",
            "You tell me.",
            "आज मौसम कैसा है?",
            "मुझे नींद आ रही है।",
            "তুমি বলো।",
            "আজকের আবহাওয়া কেমন?",
        ):
            with self.subTest(text=text):
                self.assertEqual(classify(text), FINISHED)

    def test_no_punctuation_or_no_text_is_unsure(self) -> None:
        for text in ("", "   ", "what time is it", "आज मौसम"):
            with self.subTest(text=text):
                self.assertEqual(classify(text), UNSURE)
        self.assertEqual(classify("so"), UNFINISHED)
        self.assertEqual(classify("like"), UNFINISHED)


if __name__ == "__main__":
    unittest.main()
