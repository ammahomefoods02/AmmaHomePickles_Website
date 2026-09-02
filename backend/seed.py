import os
from datetime import datetime, timezone
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv()
db=MongoClient(os.getenv("MONGO_URI"))[os.getenv("DATABASE_NAME","amma-home-pickles-app")]
products=[
("Mango Avakaya","Traditional Mango Pickle","Pickles",[( "250g",213),( "500g",425),( "1kg",850)]),
("Gongura Pickle","Tangy traditional gongura pickle","Pickles",[("250g",200),("500g",400),("1kg",800)]),
("Mutton Pickle","Rich homemade mutton pickle","Pickles",[("250g",400),("500g",800),("1kg",1600)]),
("Lemon Pickle","Classic homemade lemon pickle","Pickles",[("250g",175),("500g",350),("1kg",700)]),
("Chakodi","Crispy traditional snack","Pindi Vantalu",[("250g",130),("500g",250),("1kg",500)]),
("Murukulu","Crispy spiral traditional snack","Pindi Vantalu",[("250g",125),("500g",240),("1kg",480)]),
("Sakinalu","Festive traditional Telangana snack","Pindi Vantalu",[("250g",140),("500g",275),("1kg",550)]),
("Chekkalu","Crunchy homemade rice snack","Pindi Vantalu",[("250g",115),("500g",225),("1kg",450)]),
("Mixture","Premium homemade mixture","Pindi Vantalu",[("250g",135),("500g",260),("1kg",520)]),
("Boondi","Traditional crispy boondi","Pindi Vantalu",[("250g",105),("500g",200),("1kg",400)]),
]
for name,desc,cat,variants in products:
    db.products.update_one({"name":name},{"$setOnInsert":{"name":name,"subtitle":desc,"description":desc,"category":cat,"images":[],"variants":[{"weight":w,"price":p} for w,p in variants],"tags":["homemade","traditional"],"isVeg":True,"rating":4.8,"reviews":0,"is_active":True,"featured":True,"show_home":True,"show_gallery":True,"gallery_order":0,"created_at":datetime.now(timezone.utc)}},upsert=True)
print("Seed complete")
