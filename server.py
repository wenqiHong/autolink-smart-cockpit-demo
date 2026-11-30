#!/usr/bin/env python3
"""Autolink local demo server.

- Serves the static UI.
- Provides /api/status and /api/agent.
- Uses OpenRouter's free router when an API key is available.
- Falls back to a deterministic local agent so the demo always works.

No third-party Python packages are required.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
HOST = os.environ.get("AUTOLINK_HOST", "127.0.0.1")
PORT = int(os.environ.get("AUTOLINK_PORT", "8000"))
OPENROUTER_MODEL = os.environ.get("OPENROUTER_MODEL", "openrouter/free")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
LOCAL_MODEL = "Autolink Rule Agent"

SYSTEM_PROMPT = """你是车联天下 Autolink 智能座舱任务规划 Agent。你的任务是把用户的自然语言目标转换为安全、清晰、可执行的车机任务流。

必须遵守：
1. 驾驶安全 > 法律/权限 > 时间约束 > 用户偏好 > 娱乐推荐。
2. 支付、发送外部消息、读取敏感日程、保存长期记忆必须要求用户确认。
3. 驾驶中不要建议复杂触控，复杂操作标记为停车后处理。
4. 只返回一个 JSON 对象，不要 Markdown，不要解释文字。
5. 每个导航/停靠相关步骤必须在 title 或 subtitle 中明确写出目的地或停靠点，例如“导航前往机场”“推荐医院停车点”，不要只写“规划路线”。
6. 可选返回 map_hints，帮助前端生成更准确的语义路线图。map_hints 是数组，元素形如 {"type":"origin|destination|waypoint|parking|home","label":"机场"}。
7. JSON 必须使用下面结构：
{
  "assistant_message": "面向用户的一段简短中文回复",
  "goal": "一句话目标",
  "constraints": ["约束1", "约束2"],
  "intent": "plan|modify|notify|cancel_meal|route_change|general",
  "map_hints": [
    {"type": "origin", "label": "公司"},
    {"type": "destination", "label": "机场"},
    {"type": "parking", "label": "机场停车区"}
  ],
  "plan": [
    {
      "id": "start",
      "title": "任务标题",
      "subtitle": "补充说明",
      "time": "17:35",
      "status": "active|pending|done|blocked",
      "tool": "navigation|calendar|message|food|payment|vehicle|none",
      "requires_confirmation": false
    }
  ],
  "ui": {
    "mode": "parked|driving",
    "headline": "前台主标题",
    "subheadline": "简短状态",
    "primary_action": "主按钮文字",
    "secondary_action": "次按钮文字"
  },
  "risk": {
    "level": "low|medium|high",
    "reason": "风险原因"
  },
  "tool_calls": [
    {
      "tool": "navigation",
      "action": "route",
      "status": "ready|needs_confirmation|deferred",
      "summary": "调用说明"
    }
  ]
}
"""


@dataclass
class AgentResult:
    payload: dict[str, Any]
    provider: str
    model: str
    warning: str | None = None


def _safe_text(value: Any, default: str = "") -> str:
    return value.strip() if isinstance(value, str) and value.strip() else default


def _default_plan() -> list[dict[str, Any]]:
    return [
        {
            "id": "start",
            "title": "从公司出发",
            "subtitle": "已根据当前时间生成返程计划",
            "time": "17:35",
            "status": "active",
            "tool": "navigation",
            "requires_confirmation": False,
        },
        {
            "id": "school",
            "title": "到达小雨学校",
            "subtitle": "预计 18:12，到校提前 8 分钟",
            "time": "18:12",
            "status": "pending",
            "tool": "navigation",
            "requires_confirmation": False,
        },
        {
            "id": "pickup",
            "title": "接到小雨",
            "subtitle": "东门临时停车区",
            "time": "18:20",
            "status": "pending",
            "tool": "message",
            "requires_confirmation": True,
        },
        {
            "id": "meal",
            "title": "顺路取晚餐",
            "subtitle": "绕行约 4 分钟，支付需停车后确认",
            "time": "18:32",
            "status": "pending",
            "tool": "food",
            "requires_confirmation": True,
        },
        {
            "id": "home",
            "title": "安全到家",
            "subtitle": "预计剩余电量 17%",
            "time": "18:55",
            "status": "pending",
            "tool": "navigation",
            "requires_confirmation": False,
        },
    ]


def _normalize_payload(raw: dict[str, Any], message: str) -> dict[str, Any]:
    payload = {
        "assistant_message": _safe_text(raw.get("assistant_message"), "我已生成一条安全、可确认的任务流。"),
        "goal": _safe_text(raw.get("goal"), message[:80] or "完成本次出行目标"),
        "constraints": raw.get("constraints") if isinstance(raw.get("constraints"), list) else [],
        "intent": _safe_text(raw.get("intent"), "plan"),
        "plan": raw.get("plan") if isinstance(raw.get("plan"), list) else _default_plan(),
        "ui": raw.get("ui") if isinstance(raw.get("ui"), dict) else {},
        "risk": raw.get("risk") if isinstance(raw.get("risk"), dict) else {},
        "tool_calls": raw.get("tool_calls") if isinstance(raw.get("tool_calls"), list) else [],
        "map_hints": raw.get("map_hints") if isinstance(raw.get("map_hints"), list) else [],
    }

    valid_status = {"active", "pending", "done", "blocked"}
    normalized_plan: list[dict[str, Any]] = []
    for index, item in enumerate(payload["plan"][:8]):
        if not isinstance(item, dict):
            continue
        normalized_plan.append(
            {
                "id": _safe_text(item.get("id"), f"step-{index + 1}"),
                "title": _safe_text(item.get("title"), f"任务 {index + 1}"),
                "subtitle": _safe_text(item.get("subtitle"), "等待执行"),
                "time": _safe_text(item.get("time"), "--:--"),
                "status": item.get("status") if item.get("status") in valid_status else ("active" if index == 0 else "pending"),
                "tool": _safe_text(item.get("tool"), "none"),
                "requires_confirmation": bool(item.get("requires_confirmation", False)),
            }
        )
    payload["plan"] = normalized_plan or _default_plan()

    ui = payload["ui"]
    payload["ui"] = {
        "mode": ui.get("mode") if ui.get("mode") in {"parked", "driving"} else "parked",
        "headline": _safe_text(ui.get("headline"), payload["goal"]),
        "subheadline": _safe_text(ui.get("subheadline"), "Agent 已组织导航、时间与安全边界"),
        "primary_action": _safe_text(ui.get("primary_action"), "按此计划出发"),
        "secondary_action": _safe_text(ui.get("secondary_action"), "调整计划"),
    }

    risk = payload["risk"]
    payload["risk"] = {
        "level": risk.get("level") if risk.get("level") in {"low", "medium", "high"} else "low",
        "reason": _safe_text(risk.get("reason"), "当前没有需要立即处理的高风险操作"),
    }

    payload["constraints"] = [str(x)[:80] for x in payload["constraints"][:6] if str(x).strip()]
    payload["tool_calls"] = [x for x in payload["tool_calls"][:8] if isinstance(x, dict)]
    normalized_hints: list[dict[str, str]] = []
    for hint in payload["map_hints"][:8]:
        if isinstance(hint, str) and hint.strip():
            normalized_hints.append({"type": "waypoint", "label": hint.strip()[:40]})
        elif isinstance(hint, dict):
            label = _safe_text(hint.get("label"), "")[:40]
            hint_type = _safe_text(hint.get("type"), "waypoint")[:20]
            if label:
                normalized_hints.append({"type": hint_type, "label": label})
    payload["map_hints"] = normalized_hints
    return payload


def _extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        parsed = json.loads(text[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("模型没有返回有效 JSON")


def _local_agent(message: str, context: dict[str, Any] | None = None) -> AgentResult:
    text = message.strip() or "下班回家，先接小雨，顺路取晚餐，别迟到"
    lower = text.lower()
    context = context or {}

    is_cancel_meal = any(k in text for k in ["不买饭", "取消晚餐", "不用买饭", "不取餐", "取消取餐"])
    is_notify = any(k in text for k in ["通知家人", "告诉家人", "发消息", "通知妈妈", "通知老师"])
    is_incident = any(k in text for k in ["事故", "堵车", "封路", "迟到"])
    is_airport = "机场" in text
    is_coffee = "咖啡" in text
    is_milk_tea = "奶茶" in text
    is_trip = any(k in text for k in ["出差", "航班", "高铁"])

    if is_notify:
        payload = {
            "assistant_message": "我可以为你生成预计到达消息，但发送属于对外操作，需要你确认。",
            "goal": "通知家人当前行程进度",
            "constraints": ["发送前必须确认", "驾驶中只显示简短确认"],
            "intent": "notify",
            "plan": _default_plan(),
            "ui": {
                "mode": "driving" if context.get("driving") else "parked",
                "headline": "预计到达消息已准备好",
                "subheadline": "“预计 18:12 到学校东门。”",
                "primary_action": "确认发送",
                "secondary_action": "暂不发送",
            },
            "risk": {"level": "medium", "reason": "对外发送消息需要用户确认"},
            "tool_calls": [
                {"tool": "message", "action": "send_eta", "status": "needs_confirmation", "summary": "向家人发送预计到达时间"}
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    if is_cancel_meal:
        plan = [item for item in _default_plan() if item["id"] != "meal"]
        plan[-1]["time"] = "18:43"
        plan[-1]["subtitle"] = "取消取餐后预计提前 12 分钟到家"
        payload = {
            "assistant_message": "晚餐任务已从计划中移除，接到小雨后将直接回家。",
            "goal": "接到小雨后直接回家",
            "constraints": ["优先准时接孩子", "取消操作可撤销"],
            "intent": "cancel_meal",
            "plan": plan,
            "ui": {
                "mode": "driving" if context.get("driving") else "parked",
                "headline": "晚餐任务已暂停",
                "subheadline": "预计 18:43 到家",
                "primary_action": "确认新计划",
                "secondary_action": "恢复取餐",
            },
            "risk": {"level": "low", "reason": "任务调整可随时撤销"},
            "tool_calls": [
                {"tool": "food", "action": "remove_stop", "status": "ready", "summary": "从行程中移除取餐点"}
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    if is_incident:
        plan = _default_plan()
        plan[1]["time"] = "18:17"
        plan[1]["subtitle"] = "替代路线多行驶 3 公里，仍可提前到校"
        payload = {
            "assistant_message": "前方发生拥堵，我已找到一条可在 18:17 到校的替代路线。切换路线需要你简短确认。",
            "goal": "避开拥堵并准时到校",
            "constraints": ["18:20 前到校", "电量足够", "路线变更需确认"],
            "intent": "route_change",
            "plan": plan,
            "ui": {
                "mode": "driving",
                "headline": "前方拥堵，建议切换路线",
                "subheadline": "新路线预计 18:17 到达，多行驶 3 公里",
                "primary_action": "切换新路线",
                "secondary_action": "保持原路线",
            },
            "risk": {"level": "high", "reason": "原路线存在迟到风险，需在驾驶中快速确认"},
            "tool_calls": [
                {"tool": "navigation", "action": "reroute", "status": "needs_confirmation", "summary": "切换到替代路线"}
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    if is_airport or is_trip:
        destination = "机场" if is_airport else "高铁站"
        plan = [
            {"id": "start", "title": "确认出发时间", "subtitle": "已读取行程时间与当前位置", "time": "07:10", "status": "active", "tool": "calendar", "requires_confirmation": False},
            {"id": "route", "title": f"导航前往{destination}", "subtitle": "已预留安检与拥堵缓冲", "time": "07:20", "status": "pending", "tool": "navigation", "requires_confirmation": False},
            {"id": "parking", "title": "推荐停车或落客区", "subtitle": "接近目的地时动态生成入口卡片", "time": "08:00", "status": "pending", "tool": "navigation", "requires_confirmation": False},
            {"id": "reminder", "title": "提醒证件与行李", "subtitle": "仅在停车或低负荷状态展示详情", "time": "08:05", "status": "pending", "tool": "calendar", "requires_confirmation": False},
        ]
        payload = {
            "assistant_message": f"我已按到达时间倒推出发计划，并把导航、停车和行程提醒组织成一个任务流。",
            "goal": f"准时到达{destination}并完成出行准备",
            "constraints": ["预留拥堵缓冲", "驾驶中不展示长文本", "敏感日程仅本次使用"],
            "intent": "plan",
            "plan": plan,
            "ui": {"mode": "parked", "headline": f"{destination}出行工作台", "subheadline": "导航、停车与提醒已合并", "primary_action": "按计划出发", "secondary_action": "调整出发时间"},
            "risk": {"level": "low", "reason": "当前处于停车状态，可完整查看计划"},
            "tool_calls": [
                {"tool": "calendar", "action": "read_trip", "status": "ready", "summary": "读取本次行程时间"},
                {"tool": "navigation", "action": "route", "status": "ready", "summary": f"规划到{destination}的路线"},
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    if is_milk_tea:
        plan = [
            {"id": "start", "title": "从当前位置出发", "subtitle": "已读取车辆位置与电量", "time": "现在", "status": "active", "tool": "navigation", "requires_confirmation": False},
            {"id": "route", "title": "导航前往奶茶店", "subtitle": "门店停靠和返回路线已准备", "time": "18:18", "status": "pending", "tool": "navigation", "requires_confirmation": False},
            {"id": "arrive", "title": "到达奶茶店", "subtitle": "点单和支付需停车后确认", "time": "18:20", "status": "pending", "tool": "food", "requires_confirmation": True},
        ]
        payload = {
            "assistant_message": "我已把前往奶茶店的导航、到店停靠和停车后确认整理成任务流。",
            "goal": "前往奶茶店喝杯奶茶",
            "constraints": ["驾驶中不点单", "支付停车后确认", "路线变化需二次确认"],
            "intent": "plan",
            "plan": plan,
            "ui": {"mode": "parked", "headline": "奶茶店出行工作台", "subheadline": "路线和到店确认已合并", "primary_action": "按计划出发", "secondary_action": "更换门店"},
            "risk": {"level": "medium", "reason": "点单和支付需要停车后确认"},
            "map_hints": [{"type": "destination", "label": "奶茶店"}],
            "tool_calls": [
                {"tool": "navigation", "action": "route", "status": "ready", "summary": "规划到奶茶店的路线"},
                {"tool": "food", "action": "prepare_order", "status": "deferred", "summary": "到店停车后再确认点单"},
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    if is_coffee:
        plan = [
            {**_default_plan()[0]},
            {**_default_plan()[1], "time": "18:14", "subtitle": "保持 6 分钟到校缓冲"},
            {"id": "coffee", "title": "顺路取咖啡", "subtitle": "绕行约 3 分钟，支付停车后确认", "time": "18:28", "status": "pending", "tool": "food", "requires_confirmation": True},
            {**_default_plan()[-1], "time": "18:52", "subtitle": "咖啡取完后直接回家，预计电量 16%"},
        ]
        payload = {
            "assistant_message": "我已找到不影响接孩子时间的顺路咖啡方案，订单会在停车后确认。",
            "goal": "下班接孩子并顺路取咖啡",
            "constraints": ["18:20 前到校", "绕行不超过 5 分钟", "支付停车后确认"],
            "intent": "modify",
            "plan": plan,
            "ui": {"mode": "parked", "headline": "顺路咖啡已加入任务流", "subheadline": "预计绕行 3 分钟，不影响到校时间", "primary_action": "加入路线", "secondary_action": "更换门店"},
            "risk": {"level": "medium", "reason": "支付需要停车后确认"},
            "tool_calls": [
                {"tool": "food", "action": "search_coffee", "status": "ready", "summary": "搜索顺路咖啡店"},
                {"tool": "payment", "action": "prepare_order", "status": "deferred", "summary": "停车后确认支付"},
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    general_destinations = [
        ("医院", "医院", "18:08", "就诊提醒与临停信息已合并"),
        ("超市", "商超", "18:24", "购物停靠点已加入路线"),
        ("商场", "商场", "18:30", "停车入口和返回路线已准备"),
    ]
    for keyword, destination, eta, detail in general_destinations:
        if keyword not in text:
            continue
        plan = [
            {"id": "start", "title": "从当前位置出发", "subtitle": "已读取车辆位置与电量", "time": "现在", "status": "active", "tool": "navigation", "requires_confirmation": False},
            {"id": "route", "title": f"导航前往{destination}", "subtitle": detail, "time": eta, "status": "pending", "tool": "navigation", "requires_confirmation": False},
            {"id": "parking", "title": "推荐停车点", "subtitle": "接近目的地时只保留入口和步行方向", "time": eta, "status": "pending", "tool": "navigation", "requires_confirmation": False},
        ]
        if "回家" in text or "到家" in text:
            plan.append({"id": "home", "title": "完成后回家", "subtitle": "返程路线会根据停留时间重新计算", "time": "待定", "status": "pending", "tool": "navigation", "requires_confirmation": False})
        payload = {
            "assistant_message": f"我已把前往{destination}的导航、停车和后续返程整理成可执行任务流。",
            "goal": f"安全前往{destination}" + ("并安排回家路线" if len(plan) > 3 else ""),
            "constraints": ["驾驶中不展示长文本", "停车信息接近目的地再提升", "路线变化需二次确认"],
            "intent": "plan",
            "plan": plan,
            "ui": {"mode": "parked", "headline": f"{destination}出行工作台", "subheadline": "路线、停车和后续动作已随目标重组", "primary_action": "按计划出发", "secondary_action": "调整目的地"},
            "risk": {"level": "low", "reason": "当前可在出发前完整确认路线"},
            "tool_calls": [
                {"tool": "navigation", "action": "route", "status": "ready", "summary": f"规划到{destination}的路线"},
                {"tool": "vehicle", "action": "read_battery", "status": "ready", "summary": "确认电量满足本次行程"},
            ],
        }
        return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)

    payload = {
        "assistant_message": "我已把导航、到校时间、取餐和车辆电量组织成一条可执行任务流。",
        "goal": "准时接到小雨，顺路取晚餐并安全回家",
        "constraints": ["18:20 前到校", "取餐绕行不超过 5 分钟", "支付停车后确认", "到家电量保持 15% 以上"],
        "intent": "plan",
        "plan": _default_plan(),
        "ui": {
            "mode": "parked",
            "headline": "今晚回家计划",
            "subheadline": "接小雨 → 取晚餐 → 回家",
            "primary_action": "按此计划出发",
            "secondary_action": "调整计划",
        },
        "risk": {"level": "low", "reason": "当前处于停车状态，计划可完整确认"},
        "tool_calls": [
            {"tool": "calendar", "action": "read_school_time", "status": "ready", "summary": "读取放学时间"},
            {"tool": "navigation", "action": "route", "status": "ready", "summary": "规划到学校和回家的路线"},
            {"tool": "vehicle", "action": "read_battery", "status": "ready", "summary": "检查剩余电量"},
            {"tool": "food", "action": "search_meal", "status": "ready", "summary": "搜索顺路取餐点"},
        ],
    }
    return AgentResult(_normalize_payload(payload, text), "local", LOCAL_MODEL)


def _openrouter_agent(message: str, api_key: str, context: dict[str, Any] | None = None) -> AgentResult:
    request_body = {
        "model": OPENROUTER_MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "user_message": message,
                        "context": context or {},
                        "demo_defaults": {
                            "current_time": "17:32",
                            "battery": 31,
                            "school_deadline": "18:20",
                            "current_location": "公司",
                            "home": "家",
                        },
                    },
                    ensure_ascii=False,
                ),
            },
        ],
        "temperature": 0.2,
        "max_tokens": 1800,
    }
    request = urllib.request.Request(
        OPENROUTER_URL,
        data=json.dumps(request_body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "http://localhost:8000",
            "X-Title": "Autolink AI Cockpit Demo",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            data = json.loads(response.read().decode("utf-8"))
        choice = data.get("choices", [{}])[0]
        content = choice.get("message", {}).get("content", "")
        parsed = _extract_json(content)
        model_used = data.get("model") or OPENROUTER_MODEL
        return AgentResult(_normalize_payload(parsed, message), "openrouter", str(model_used))
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
        fallback = _local_agent(message, context)
        fallback.warning = f"免费模型调用失败，已自动切换离线 Agent：{exc}"
        return fallback


class AutolinkHandler(SimpleHTTPRequestHandler):
    server_version = "Autolink/2.0"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        sys.stdout.write("[Autolink] " + (format % args) + "\n")

    def _send_json(self, payload: dict[str, Any], status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/api/status":
            env_key = bool(os.environ.get("OPENROUTER_API_KEY", "").strip())
            self._send_json(
                {
                    "ok": True,
                    "provider": "openrouter" if env_key else "local",
                    "model": OPENROUTER_MODEL if env_key else LOCAL_MODEL,
                    "free_router": OPENROUTER_MODEL == "openrouter/free",
                    "key_source": "environment" if env_key else "none",
                }
            )
            return
        if self.path == "/health":
            self._send_json({"ok": True})
            return
        super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/api/agent":
            self._send_json({"ok": False, "error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length <= 0 or content_length > 200_000:
                raise ValueError("请求体为空或过大")
            raw = self.rfile.read(content_length)
            body = json.loads(raw.decode("utf-8"))
            message = _safe_text(body.get("message"), "下班回家，先接小雨，顺路取晚餐，别迟到")
            context = body.get("context") if isinstance(body.get("context"), dict) else {}
            header_key = self.headers.get("X-OpenRouter-Key", "").strip()
            env_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
            api_key = header_key or env_key

            result = _openrouter_agent(message, api_key, context) if api_key else _local_agent(message, context)
            self._send_json(
                {
                    "ok": True,
                    "provider": result.provider,
                    "model": result.model,
                    "warning": result.warning,
                    "data": result.payload,
                }
            )
        except (ValueError, json.JSONDecodeError) as exc:
            self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except Exception as exc:  # defensive boundary for demo stability
            self._send_json({"ok": False, "error": f"服务器异常：{exc}"}, HTTPStatus.INTERNAL_SERVER_ERROR)


def main() -> None:
    os.chdir(ROOT)
    server = ThreadingHTTPServer((HOST, PORT), AutolinkHandler)
    print("=" * 68)
    print("车联天下 Autolink 生成式智能座舱演示已启动")
    print(f"打开浏览器访问: http://{HOST}:{PORT}")
    print("按 Ctrl+C 停止服务")
    print("=" * 68)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAutolink 服务已停止")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
