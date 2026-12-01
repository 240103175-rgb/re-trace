#!/usr/bin/env python3
"""Generates dashboards/retrace.json (the Grafana dashboard for Re:Trace).

Edit panels here and run `python3 deploy/grafana/build-dashboard.py`; the JSON is committed so
Grafana can provision it without Python. Metric names: backend/src/observability/metrics.js.
"""
import json
from pathlib import Path

PROM = {"type": "prometheus", "uid": "prometheus"}
LOKI = {"type": "loki", "uid": "loki"}
TEMPO = {"type": "tempo", "uid": "tempo"}
ENV = 'deployment_environment_name="$env"'

panels = []
y = 0
next_id = 1


def _id():
    global next_id
    next_id += 1
    return next_id - 1


def row(title):
    global y
    panels.append({"id": _id(), "type": "row", "title": title, "collapsed": False, "gridPos": {"h": 1, "w": 24, "x": 0, "y": y}, "panels": []})
    y += 1


def place(items, h):
    """Lay out panels left-to-right on one line, widths given per panel."""
    global y
    x = 0
    for p, w in items:
        p["gridPos"] = {"h": h, "w": w, "x": x, "y": y}
        x += w
        panels.append(p)
    y += h


def target(expr, legend="", ref="A", **extra):
    return {"datasource": PROM, "expr": expr, "legendFormat": legend, "refId": ref, **extra}


def stat(title, expr, unit="short", thresholds=None, description="", decimals=None):
    steps = thresholds or [{"color": "green", "value": None}]
    p = {
        "id": _id(), "type": "stat", "title": title, "description": description, "datasource": PROM,
        "targets": [target(expr, instant=True)],
        "fieldConfig": {"defaults": {"unit": unit, "thresholds": {"mode": "absolute", "steps": steps}, "color": {"mode": "thresholds"}}, "overrides": []},
        "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}, "colorMode": "background", "graphMode": "area", "textMode": "value"},
    }
    if decimals is not None:
        p["fieldConfig"]["defaults"]["decimals"] = decimals
    return p


def ts(title, targets, unit="short", stack=False, description="", bars=False):
    return {
        "id": _id(), "type": "timeseries", "title": title, "description": description, "datasource": PROM,
        "targets": targets,
        "fieldConfig": {
            "defaults": {
                "unit": unit,
                "custom": {
                    "drawStyle": "bars" if bars else "line",
                    "lineWidth": 2, "fillOpacity": 25 if stack or bars else 8, "showPoints": "never",
                    "stacking": {"mode": "normal" if stack else "none", "group": "A"},
                },
                "color": {"mode": "palette-classic"},
            },
            "overrides": [],
        },
        "options": {"legend": {"displayMode": "list", "placement": "bottom"}, "tooltip": {"mode": "multi", "sort": "desc"}},
    }


def bargauge(title, expr, legend, description=""):
    return {
        "id": _id(), "type": "bargauge", "title": title, "description": description, "datasource": PROM,
        "targets": [target(expr, legend, instant=True, format="time_series")],
        "fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "palette-classic"}, "min": 0}, "overrides": []},
        "options": {"orientation": "horizontal", "displayMode": "gradient", "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}, "showUnfilled": True},
    }


rate = lambda m, extra="", w="$__rate_interval": f"{m}{{{ENV}{extra}}}[{w}]"

# ---------------------------------------------------------------- overview
row("Overview — $env")
place([
    (stat("Requests / s", f"sum(rate({rate('retrace_http_request_duration_seconds_count')}))", "reqps", decimals=2), 4),
    (stat("5xx error rate",
          f"sum(rate({rate('retrace_http_request_duration_seconds_count', ',http_response_status_code=~\"5..\"')})) / clamp_min(sum(rate({rate('retrace_http_request_duration_seconds_count')})), 1e-9)",
          "percentunit",
          [{"color": "green", "value": None}, {"color": "orange", "value": 0.01}, {"color": "red", "value": 0.05}],
          "Alert RetraceHighErrorRate fires above 5%"), 4),
    (stat("p95 latency",
          f"histogram_quantile(0.95, sum by (le) (rate({rate('retrace_http_request_duration_seconds_bucket')})))",
          "s",
          [{"color": "green", "value": None}, {"color": "orange", "value": 0.5}, {"color": "red", "value": 1}],
          "Alert RetraceHighLatency fires above 1 s"), 4),
    (stat("Open cases", f'sum(retrace_cases{{{ENV},case_status=~"open|in_review"}})', "short",
          description="Cases with status open or in_review"), 4),
    (stat("Users", f"sum(retrace_users{{{ENV}}})"), 4),
    (stat("Firing alerts", f'count(ALERTS{{alertstate="firing",{ENV}}}) or vector(0)', "short",
          [{"color": "green", "value": None}, {"color": "red", "value": 1}]), 4),
], 4)

# ---------------------------------------------------------------- investigation workload (business)
row("Investigations — application metrics")
place([
    (ts("Investigation activity (per 5 min)", [
        target(f"sum(increase(retrace_cases_created_total{{{ENV}}}[5m]))", "cases opened", "A"),
        target(f"sum(increase(retrace_evidence_added_total{{{ENV}}}[5m]))", "evidence added", "B"),
        target(f"sum(increase(retrace_entities_created_total{{{ENV}}}[5m]))", "entities extracted", "C"),
        target(f"sum(increase(retrace_relationships_created_total{{{ENV}}}[5m]))", "relationships linked", "D"),
        target(f"sum(increase(retrace_reports_generated_total{{{ENV}}}[5m]))", "reports generated", "E"),
    ], bars=True, stack=True, description="What investigators are doing right now"), 12),
    (ts("Risk assessments by level (per 5 min)", [
        target(f"sum by (risk_level) (increase(retrace_risk_assessments_total{{{ENV}}}[5m]))", "{{risk_level}}"),
    ], stack=True, bars=True, description="A risk score is an indicator, never proof. Alert RetraceHighRiskSurge watches the 'high' series."), 12),
], 8)
place([
    (bargauge("Evidence by type (selected range)", f"sum by (evidence_type) (increase(retrace_evidence_added_total{{{ENV}}}[$__range]))", "{{evidence_type}}"), 6),
    (bargauge("Entities by type (selected range)", f"sum by (entity_type) (increase(retrace_entities_created_total{{{ENV}}}[$__range]))", "{{entity_type}}"), 6),
    (bargauge("Cases by status (now)", f"sum by (case_status) (retrace_cases{{{ENV}}})", "{{case_status}}"), 6),
    ({
        "id": _id(), "type": "heatmap", "title": "Risk score distribution", "datasource": PROM,
        "description": "How risky the assessed cases are (0–100)",
        "targets": [target(f"sum by (le) (increase(retrace_risk_score_bucket{{{ENV}}}[$__interval]))", "{{le}}", format="heatmap")],
        "options": {"calculate": False, "yAxis": {"unit": "short"}, "color": {"scheme": "Oranges", "mode": "scheme"}, "cellGap": 1},
        "fieldConfig": {"defaults": {}, "overrides": []},
    }, 6),
], 8)

# ---------------------------------------------------------------- API health
row("API — RED metrics")
place([
    (ts("Requests by route", [
        target(f"sum by (http_route) (rate({rate('retrace_http_request_duration_seconds_count')}))", "{{http_route}}"),
    ], "reqps"), 8),
    (ts("Responses by status", [
        target(f"sum by (http_response_status_code) (rate({rate('retrace_http_request_duration_seconds_count')}))", "{{http_response_status_code}}"),
    ], "reqps", stack=True), 8),
    (ts("Latency percentiles", [
        target(f"histogram_quantile(0.50, sum by (le) (rate({rate('retrace_http_request_duration_seconds_bucket')})))", "p50", "A"),
        target(f"histogram_quantile(0.95, sum by (le) (rate({rate('retrace_http_request_duration_seconds_bucket')})))", "p95", "B"),
        target(f"histogram_quantile(0.99, sum by (le) (rate({rate('retrace_http_request_duration_seconds_bucket')})))", "p99", "C"),
    ], "s"), 8),
], 8)

# ---------------------------------------------------------------- security
row("Access & security")
place([
    (ts("Sign-ins", [
        target(f"sum by (result) (rate({rate('retrace_auth_logins_total')}))", "{{result}}"),
    ], "ops", description="Alert RetraceLoginFailureSpike: failures > 50% and > 6/min"), 8),
    (ts("Rejected requests by error code", [
        target(f"sum by (error_code) (rate({rate('retrace_business_errors_total')}))", "{{error_code}}"),
    ], "ops", stack=True, description="validation_error, forbidden, not_found, case_locked, invalid_credentials …"), 8),
    (ts("New accounts (per hour)", [
        target(f"sum(increase(retrace_users_registered_total{{{ENV}}}[1h]))", "registrations"),
    ], bars=True), 8),
], 8)

# ---------------------------------------------------------------- logs and traces
row("Logs & traces")
place([
    ({
        "id": _id(), "type": "logs", "title": "Errors and warnings (Loki)", "datasource": LOKI,
        "targets": [{"datasource": LOKI, "refId": "A", "expr": '{service_name="retrace-api", deployment_environment_name="$env"} | severity_text=~"ERROR|WARN"'}],
        "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True, "prettifyLogMessage": False},
    }, 12),
    ({
        "id": _id(), "type": "table", "title": "Slow or failed traces (Tempo)", "datasource": TEMPO,
        "description": "Spans with errors or slower than 500 ms. Click a trace ID to open it.",
        "targets": [{"datasource": TEMPO, "refId": "A", "queryType": "traceql", "limit": 20, "tableType": "traces",
                     "query": '{ resource.deployment.environment.name = "$env" && (status = error || duration > 500ms) }'}],
        "fieldConfig": {"defaults": {}, "overrides": []},
        "options": {"showHeader": True},
    }, 12),
], 10)
place([
    ({
        "id": _id(), "type": "logs", "title": "All application logs", "datasource": LOKI,
        "targets": [{"datasource": LOKI, "refId": "A", "expr": '{service_name="retrace-api", deployment_environment_name="$env"}'}],
        "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True},
    }, 24),
], 9)

dashboard = {
    "uid": "retrace-app",
    "title": "Re:Trace — Application",
    "description": "Application-specific metrics, API health, logs and traces for development and production.",
    "tags": ["retrace", "opentelemetry"],
    "timezone": "browser",
    "refresh": "30s",
    "time": {"from": "now-3h", "to": "now"},
    "schemaVersion": 39,
    "version": 1,
    "editable": True,
    "graphTooltip": 1,
    "templating": {"list": [{
        "name": "env", "label": "Environment", "type": "query", "datasource": PROM,
        "query": {"query": "label_values(retrace_users, deployment_environment_name)", "refId": "env"},
        "definition": "label_values(retrace_users, deployment_environment_name)",
        "current": {"text": "production", "value": "production"},
        "refresh": 2, "includeAll": False, "multi": False, "sort": 1,
    }]},
    "annotations": {"list": [
        {"builtIn": 1, "datasource": {"type": "grafana", "uid": "-- Grafana --"}, "enable": True, "hide": True,
         "iconColor": "rgba(0, 211, 255, 1)", "name": "Annotations & Alerts", "type": "dashboard"},
        {"name": "Deploys (version changes)", "enable": True, "iconColor": "purple", "datasource": PROM,
         # A version that was not reporting 2 minutes ago = a deploy.
         "expr": f'count by (service_version) (retrace_users{{{ENV}}}) unless count by (service_version) (retrace_users{{{ENV}}} offset 2m)',
         "titleFormat": "Deploy", "textFormat": "version {{service_version}}", "step": "60s"},
    ]},
    "links": [{"title": "Runbooks", "type": "link", "url": "https://github.com/240103175-rgb/kaskelen-booking/tree/main/_docs/runbooks", "targetBlank": True}],
    "panels": panels,
}

out = Path(__file__).parent / "dashboards" / "retrace.json"
out.write_text(json.dumps(dashboard, indent=2, ensure_ascii=False) + "\n")
print(f"wrote {out} ({len(panels)} panels)")
