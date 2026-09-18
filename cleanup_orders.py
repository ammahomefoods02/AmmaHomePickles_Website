from dotenv import load_dotenv
import os
from pymongo import MongoClient
from datetime import datetime, timezone

load_dotenv("backend/.env")

client = MongoClient(os.getenv("MONGO_URI"))
db = client[os.getenv("DATABASE_NAME", "amma-home-pickles-app")]

orders = db.orders.find({
    "$or": [
        {"order_number": {"$exists": False}},
        {"order_number": None},
        {"order_number": ""}
    ]
}).sort("_id", 1)

updated = 0

for order in orders:
    order_id = str(order["_id"])[-8:].upper()

    # Use the MongoDB id suffix so every repaired order gets a stable unique number.
    order_number = f"AHF-OLD-{order_id}"

    db.orders.update_one(
        {"_id": order["_id"]},
        {"$set": {"order_number": order_number}}
    )

    print(f"Updated {order['_id']} -> {order_number}")
    updated += 1

print(f"\nOrders repaired: {updated}")

remaining = db.orders.count_documents({
    "$or": [
        {"order_number": {"$exists": False}},
        {"order_number": None},
        {"order_number": ""}
    ]
})

print(f"Orders still without order_number: {remaining}")

client.close()