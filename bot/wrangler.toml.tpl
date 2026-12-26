# Template: the deploy workflow fills in the KV namespace id and writes wrangler.toml
name = "shlepa-bot"
main = "index.js"
compatibility_date = "2024-09-23"
workers_dev = true

[triggers]
crons = ["*/15 * * * *"]

[[kv_namespaces]]
binding = "KV"
id = "__KV_ID__"

# one photo album per person (album.js); the free plan needs the SQLite kind
[[durable_objects.bindings]]
name = "ALBUM"
class_name = "Album"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["Album"]
