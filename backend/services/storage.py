import os
from pathlib import Path


class LocalStorageBackend:
    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def save_bytes(self, filename: str, content: bytes) -> str:
        target = (self.base_dir / filename).resolve()
        if self.base_dir.resolve() not in target.parents:
            raise ValueError("Invalid storage target path")
        target.write_bytes(content)
        return f"/media/uploads/{filename}"


def get_storage_backend(uploads_dir: Path) -> LocalStorageBackend:
    # Future: return S3StorageBackend when ONCHATT_S3_BUCKET is configured
    _ = os.environ.get("ONCHATT_S3_BUCKET", "")
    return LocalStorageBackend(uploads_dir)
