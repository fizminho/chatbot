# Map tools

Run from the repository root:

- `python -I map/_tools/index.py` regenerates each object cluster's `_index.md` from card frontmatter.
- `python -I map/_tools/links.py` checks local Markdown links and repository-root source paths cited by map cards.

The scripts use only the Python standard library. Generated indexes are disposable outputs; edit the cards, then regenerate.
