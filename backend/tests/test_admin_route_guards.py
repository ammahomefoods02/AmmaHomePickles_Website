"""Static regression test: every /api/admin route must declare admin_user."""
import ast
from pathlib import Path


MAIN = Path(__file__).resolve().parents[1] / "app" / "main.py"


def _decorator_path(decorator):
    if not isinstance(decorator, ast.Call) or not isinstance(decorator.func, ast.Attribute):
        return None
    if decorator.func.attr not in {"get", "post", "put", "patch", "delete", "api_route"}:
        return None
    if not decorator.args or not isinstance(decorator.args[0], ast.Constant):
        return None
    value = decorator.args[0].value
    return value if isinstance(value, str) else None


def _has_admin_dependency(function):
    args = list(function.args.defaults) + [x for x in function.args.kw_defaults if x is not None]
    for node in ast.walk(ast.Module(body=args, type_ignores=[])):
        if not isinstance(node, ast.Call):
            continue
        if isinstance(node.func, ast.Name) and node.func.id == "Depends":
            if node.args and isinstance(node.args[0], ast.Name) and node.args[0].id == "admin_user":
                return True
    return False


def test_every_admin_route_declares_admin_user_dependency():
    tree = ast.parse(MAIN.read_text(encoding="utf-8"))
    admin_routes = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for decorator in node.decorator_list:
                path = _decorator_path(decorator)
                if path and path.startswith("/api/admin/"):
                    admin_routes.append((path, node.name, _has_admin_dependency(node)))
    assert admin_routes, "No admin routes were discovered; update this test if routing is refactored."
    missing = [(path, name) for path, name, guarded in admin_routes if not guarded]
    assert not missing, f"Admin routes missing Depends(admin_user): {missing}"
