from dotenv import load_dotenv
import os
from pymongo import MongoClient
from passlib.context import CryptContext

load_dotenv("backend/.env")

mongo_uri = os.getenv("MONGO_URI")
db_name = os.getenv("DATABASE_NAME", "amma-home-pickles-app")
admin_email = os.getenv("ADMIN_EMAIL", "").strip().lower()
admin_password = os.getenv("ADMIN_PASSWORD", "")

if not mongo_uri:
    raise SystemExit("ERROR: MONGO_URI is missing from backend/.env")

if not admin_email:
    raise SystemExit("ERROR: ADMIN_EMAIL is missing from backend/.env")

if not admin_password:
    raise SystemExit("ERROR: ADMIN_PASSWORD is missing from backend/.env")

client = MongoClient(mongo_uri)
db = client[db_name]

pwd = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto"
)

user = db.users.find_one({"email": admin_email})

print("Admin email:", admin_email)
print("User found:", bool(user))

if not user:
    print("ERROR: Admin email does not exist in users collection.")
    client.close()
    raise SystemExit(1)

password_hash = pwd.hash(admin_password)

result = db.users.update_one(
    {"_id": user["_id"]},
    {
        "$set": {
            "password_hash": password_hash,
            "role": "admin"
        },
        "$unset": {
            "password": ""
        }
    }
)

updated = db.users.find_one({"_id": user["_id"]})

print("Modified:", result.modified_count)
print("Role:", updated.get("role"))
print("Hash exists:", bool(updated.get("password_hash")))
print(
    "Password matches:",
    pwd.verify(admin_password, updated.get("password_hash", ""))
)

client.close()

print()
print("ADMIN ACCOUNT FIX COMPLETE")