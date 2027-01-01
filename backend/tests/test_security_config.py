from app.security_config import build_cors_origins


def test_production_cors_excludes_local_development_origins():
    origins = build_cors_origins("https://ammahomepickles.in", True)
    assert "https://ammahomepickles.in" in origins
    assert "capacitor://localhost" in origins
    assert "http://localhost:5173" not in origins
    assert "https://localhost" not in origins
    assert not any("127.0.0.1" in origin for origin in origins)


def test_production_ignores_localhost_frontend_url():
    origins = build_cors_origins("http://localhost:5173", True)
    assert "http://localhost:5173" not in origins


def test_development_allows_local_frontend_origins():
    origins = build_cors_origins("http://localhost:5173", False)
    assert "http://localhost:5173" in origins
    assert "https://localhost" in origins


def test_origins_are_deduplicated():
    origins = build_cors_origins("https://ammahomepickles.in/", True)
    assert len(origins) == len(set(origins))
