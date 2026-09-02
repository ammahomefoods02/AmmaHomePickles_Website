from dotenv import load_dotenv
import os
from pymongo import MongoClient

load_dotenv("backend/.env")

client = MongoClient(os.getenv("MONGO_URI"))
db = client[os.getenv("DATABASE_NAME", "amma-home-pickles-app")]

emails = [
    "mahaippa11@gmail.com",
    "sp1336123@gmail.com",
    "patelmuthu28@gmail.com",
]

for email in emails:
    docs = list(
        db.users.find({"email": email}).sort("_id", 1)
    )

    print(f"\n{email}")
    print("Before:", len(docs))

    if len(docs) > 1:
        ids_to_delete = [doc["_id"] for doc in docs[1:]]
        result = db.users.delete_many({
            "_id": {"$in": ids_to_delete}
        })
        print("Deleted:", result.deleted_count)

    remaining = db.users.count_documents({"email": email})
    print("After:", remaining)

client.close()
print("\nCleanup complete.")