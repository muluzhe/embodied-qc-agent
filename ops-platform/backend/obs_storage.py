"""OBS storage operations using esdk-obs-python.

Supports two credential sources:
1. User-provided permanent AK/SK (path from OBS_CREDENTIAL_FILE, default ~/.obs_credentials)
2. ModelArts temporary credentials from /etc/secret-volume/credentials
"""
import os
import json
import configparser
from typing import Optional

_obs_client = None
_obs_endpoint = None
_cred_file = os.environ.get("OBS_CREDENTIAL_FILE", os.path.expanduser("~/.obs_credentials"))


def _load_credentials():
    """Load OBS credentials from user config or ModelArts temporary credentials."""
    if os.path.isfile(_cred_file):
        with open(_cred_file, "r") as f:
            creds = json.load(f)
        ak = creds.get("ak", "")
        sk = creds.get("sk", "")
        token = creds.get("token", "")
        endpoint = creds.get("endpoint", "")
        if ak and sk:
            return ak, sk, (token or None), (endpoint or None)

    cred_file = os.environ.get("CREDENTIAL_PROFILES_FILE", "/etc/secret-volume/credentials")
    if not os.path.isfile(cred_file):
        raise RuntimeError("No OBS credentials found. Please provide AK/SK via API.")

    parser = configparser.ConfigParser()
    parser.read(cred_file)

    section = "default"
    if not parser.has_section(section):
        sections = parser.sections()
        if sections:
            section = sections[0]
        else:
            raise RuntimeError("No sections in credentials file")

    ak = parser.get(section, "access_key_id", fallback=None)
    sk = parser.get(section, "secret_access_key", fallback=None)
    token = parser.get(section, "security_token", fallback=None)

    if not ak or not sk:
        raise RuntimeError("Missing access_key_id or secret_access_key in credentials file")

    return ak, sk, token, None


def save_credentials(ak: str, sk: str, token: str = "", endpoint: str = ""):
    """Save user-provided OBS credentials."""
    creds = {"ak": ak, "sk": sk, "token": token, "endpoint": endpoint}
    with open(_cred_file, "w") as f:
        json.dump(creds, f)
    global _obs_client
    _obs_client = None
    return {"ok": True}


def has_credentials():
    """Check if credentials are available."""
    if os.path.isfile(_cred_file):
        return True
    cred_file = os.environ.get("CREDENTIAL_PROFILES_FILE", "/etc/secret-volume/credentials")
    return os.path.isfile(cred_file)


def get_obs_client():
    """Get or create OBS client singleton."""
    global _obs_client, _obs_endpoint
    if _obs_client is not None:
        return _obs_client

    from obs import ObsClient

    ak, sk, token, user_endpoint = _load_credentials()
    endpoint = user_endpoint or os.environ.get("OBS_ENDPOINT", "https://obs.cn-southwest-2.myhuaweicloud.com")
    server = endpoint.replace("https://", "").replace("http://", "")

    kwargs = {
        "access_key_id": ak,
        "secret_access_key": sk,
        "server": server,
    }
    if token:
        kwargs["security_token"] = token

    _obs_client = ObsClient(**kwargs)
    _obs_endpoint = server
    return _obs_client


def list_buckets():
    """List all available OBS buckets."""
    client = get_obs_client()
    resp = client.listBuckets()
    if resp.status < 300:
        buckets = []
        for b in resp.body.buckets:
            buckets.append({
                "name": b.name,
                "creation_date": b.creationDate,
                "location": getattr(b, "location", ""),
            })
        return buckets
    else:
        raise RuntimeError(f"listBuckets failed: {resp.errorCode} - {resp.errorMessage}")


def list_objects(bucket_name: str, prefix: str = "", max_keys: int = 100):
    """List objects in an OBS bucket."""
    client = get_obs_client()
    resp = client.listObjects(bucket_name, prefix=prefix, max_keys=max_keys)
    if resp.status < 300:
        objects = []
        for obj in resp.body.contents:
            objects.append({
                "key": obj.key,
                "size": obj.size,
                "last_modified": obj.lastModified,
            })
        prefixes = []
        if resp.body.commonPrefixs:
            for p in resp.body.commonPrefixs:
                prefixes.append(p.prefix)
        return {"objects": objects, "prefixes": prefixes, "truncated": resp.body.isTruncated}
    else:
        raise RuntimeError(f"listObjects failed: {resp.errorCode} - {resp.errorMessage}")


def upload_file(bucket_name: str, object_key: str, file_path: str):
    """Upload a local file to OBS bucket."""
    client = get_obs_client()
    resp = client.putFile(bucket_name, object_key, file_path)
    if resp.status < 300:
        return {"ok": True, "key": object_key, "bucket": bucket_name}
    else:
        raise RuntimeError(f"putFile failed: {resp.errorCode} - {resp.errorMessage}")


def upload_file_multipart(bucket_name: str, object_key: str, file_path: str, part_size: int = 10 * 1024 * 1024):
    """Upload a large file using multipart upload."""
    client = get_obs_client()

    resp = client.initiateMultipartUpload(bucket_name, object_key)
    if resp.status >= 300:
        raise RuntimeError(f"initiateMultipartUpload failed: {resp.errorCode} - {resp.errorMessage}")

    upload_id = resp.body.uploadId
    file_size = os.path.getsize(file_path)
    parts = []

    try:
        part_number = 1
        with open(file_path, "rb") as f:
            while True:
                data = f.read(part_size)
                if not data:
                    break
                resp = client.uploadPart(bucket_name, object_key, part_number, upload_id, data)
                if resp.status >= 300:
                    raise RuntimeError(f"uploadPart {part_number} failed: {resp.errorCode} - {resp.errorMessage}")
                parts.append({"partNumber": part_number, "eTag": resp.body.etag})
                part_number += 1

        resp = client.completeMultipartUpload(bucket_name, object_key, upload_id, parts)
        if resp.status >= 300:
            raise RuntimeError(f"completeMultipartUpload failed: {resp.errorCode} - {resp.errorMessage}")

        return {"ok": True, "key": object_key, "bucket": bucket_name, "size": file_size, "parts": len(parts)}
    except Exception as e:
        client.abortMultipartUpload(bucket_name, object_key, upload_id)
        raise


def download_file(bucket_name: str, object_key: str, local_path: str):
    """Download an object from OBS to local file."""
    client = get_obs_client()
    resp = client.getFile(bucket_name, object_key, local_path)
    if resp.status < 300:
        return {"ok": True, "key": object_key, "local_path": local_path}
    else:
        raise RuntimeError(f"getFile failed: {resp.errorCode} - {resp.errorMessage}")


def delete_object(bucket_name: str, object_key: str):
    """Delete an object from OBS bucket."""
    client = get_obs_client()
    resp = client.deleteObject(bucket_name, object_key)
    if resp.status < 300:
        return {"ok": True, "key": object_key}
    else:
        raise RuntimeError(f"deleteObject failed: {resp.errorCode} - {resp.errorMessage}")


def create_bucket(bucket_name: str, location: str = "cn-southwest-2"):
    """Create a new OBS bucket."""
    client = get_obs_client()
    resp = client.createBucket(bucket_name, location=location)
    if resp.status < 300:
        return {"ok": True, "bucket": bucket_name}
    else:
        raise RuntimeError(f"createBucket failed: {resp.errorCode} - {resp.errorMessage}")
