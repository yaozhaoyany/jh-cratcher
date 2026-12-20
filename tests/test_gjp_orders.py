import subprocess
import sys
import unittest
from pathlib import Path


class OrderEntry(unittest.TestCase):
    def test_compatibility_entry(self):
        entry = Path(__file__).resolve().parents[1] / "scripts" / "gjp_orders.py"
        result = subprocess.run([sys.executable, "-B", str(entry), "--help"],
                                capture_output=True, check=True)
        self.assertIn(b"--warehouse", result.stdout)
        self.assertNotIn(b"--cache", result.stdout)
