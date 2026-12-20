"""Compatibility entry point. ERP order processing lives in gjp-updater."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "gjp-updater"))
from gjp_updater.outbound import main

if __name__ == "__main__":
    main()
