from dotenv import load_dotenv
import os
from pymongo import MongoClient

load_dotenv("backend/.env")

client = MongoClient(os.getenv("MONGO_URI"))
db = client[os.getenv("DATABASE_NAME", "amma-home-pickles-app")]

email = "ammahomefoods02@gmail.com"

user = db.users.find_one({"email": email})

if not user:
    print("User not found")
else:
    old_password = user.get("password")

    if not old_password:
        print("ERROR: Old password hash not found")
    else:
        result = db.users.update_one(
            {"_id": user["_id"]},
            {
                "$set": {
                    "password_hash": old_password,
                    "role": "customer"
                },
                "$unset": {
                    "password": ""
                }
            }
        )

        print("Modified:", result.modified_count)

        updated = db.users.find_one(
            {"_id": user["_id"]},
            {"email": 1, "password_hash": 1, "password": 1, "role": 1}
        )

        print("Updated user:")
        print(updated)

client.close()