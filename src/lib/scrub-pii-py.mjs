// Fixed python program for scrub.pii. User data only ever arrives as JSON on stdin; it is never part of this source.
export const PII_PY = `
import sys, json
try:
    req = json.load(sys.stdin)
    try:
        from presidio_analyzer import AnalyzerEngine
    except ImportError:
        print(json.dumps({"error": "import", "module": "presidio_analyzer"})); sys.exit(0)
    if req["mode"] == "redact":
        try:
            from presidio_anonymizer import AnonymizerEngine
        except ImportError:
            print(json.dumps({"error": "import", "module": "presidio_anonymizer"})); sys.exit(0)
    try:
        engine = AnalyzerEngine()
    except (OSError, ImportError) as e:
        print(json.dumps({"error": "model", "detail": type(e).__name__})); sys.exit(0)
    res = engine.analyze(text=req["text"], entities=req["entities"], language=req["language"], score_threshold=req["min_score"])
    out = {"results": [{"entity": r.entity_type, "start": r.start, "end": r.end, "score": round(r.score, 4)} for r in res]}
    if req["mode"] == "redact":
        out["redacted"] = AnonymizerEngine().anonymize(text=req["text"], analyzer_results=res).text
    try:
        import presidio_analyzer, importlib.metadata as m
        out["version"] = m.version("presidio-analyzer")
    except Exception:
        pass
    print(json.dumps(out))
except Exception as e:
    print(json.dumps({"error": "failed", "detail": type(e).__name__}))
`;
