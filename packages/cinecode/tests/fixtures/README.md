# Test Fixtures

Shared static inputs for this package suite live here. Keep them small and deterministic.

Most tests create their own project trees and media inside `os.tmpdir()` and remove them in a `finally` block. Put a file here only when several tests must share exactly the same bytes, and reference it with a path relative to the test file.
