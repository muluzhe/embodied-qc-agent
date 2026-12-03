"""MCP Gateway —— FastAPI 代理调 MCP Server。

Web 面板通过本模块调用 MCP 工具，共享同一套 tools/ 实现。
"""
from __future__ import annotations

import json
import os
from typing import Any

import httpx

MCP_URL = os.getenv("MCP_CLIENT_URL", "http://127.0.0.1:8765/mcp")


class MCPGateway:
    """通过 streamable-http 调 MCP Server 的工具。"""

    def __init__(self, url: str = MCP_URL) -> None:
        self.url = url
        self._client: httpx.AsyncClient | None = None
        self._req_id = 0
        self._session_id: str | None = None

    async def __aenter__(self) -> "MCPGateway":
        self._client = httpx.AsyncClient(timeout=30.0)
        return self

    async def __aexit__(self, *args: Any) -> None:
        if self._client:
            await self._client.aclose()

    async def _post(self, method: str, params: Any = None) -> dict:
        self._req_id += 1
        req = {"jsonrpc": "2.0", "id": self._req_id, "method": method}
        if params is not None:
            req["params"] = params
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self._session_id:
            headers["Mcp-Session-Id"] = self._session_id
        resp = await self._client.post(self.url, json=req, headers=headers)
        if "mcp-session-id" in resp.headers:
            self._session_id = resp.headers["mcp-session-id"]
        ct = resp.headers.get("content-type", "")
        if "text/event-stream" in ct:
            for line in resp.text.split("\n"):
                if line.startswith("data: "):
                    return json.loads(line[6:])
            return {"error": {"message": "no data in SSE response"}}
        return resp.json()

    async def initialize(self) -> None:
        await self._post("initialize", {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "api-gateway", "version": "0.1.0"},
        })
        await self._post("notifications/initialized", {})

    async def list_tools(self) -> list[dict]:
        resp = await self._post("tools/list")
        return resp.get("result", {}).get("tools", [])

    async def call_tool(self, name: str, arguments: dict[str, Any]) -> str:
        resp = await self._post("tools/call", {"name": name, "arguments": arguments})
        if "error" in resp:
            return json.dumps(resp["error"], ensure_ascii=False)
        content = resp.get("result", {}).get("content", [])
        return "\n".join(c.get("text", "") for c in content if c.get("type") == "text")


async def call_mcp_tool(name: str, arguments: dict[str, Any] | None = None) -> str:
    """便捷函数：建临时 gateway 调一次工具。"""
    async with MCPGateway() as gw:
        await gw.initialize()
        return await gw.call_tool(name, arguments or {})