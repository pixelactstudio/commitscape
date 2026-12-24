import time


def direct(asks):
    folder = asks["folder"].rstrip("/")
    day = 86_400
    now = int(time.time()) // day * day
    head = {"builtAt": now, "head": asks["sha"], "branch": asks["branch"]}
    word = "fix"
    return {
        "/v1/git/tree": {"blobs": {}, "of": head},
        "/v1/git/log": {},
        "/v1/git/coupling": {},
        "/v1/git/path-history (file)": {"path": asks["file"]},
        "/v1/git/path-history (folder)": {"path": folder},
        "/v1/git/folder-last": {"path": folder},
        "/v1/code/story": {"path": asks["file"]},
        "/v1/code/story (folder)": {"path": folder},
        "/v1/code/log": {"path": asks["file"], "page": 1},
        "/v1/code/log (all)": {"path": "", "page": 1},
        "/v1/commits/under": {"path": folder, "query": {}},
        "/v1/commits/search (words)": {"query": {"q": word}},
        "/v1/commits/search (rare words)": {"query": {"q": "zqxj never written"}},
        "/v1/commits/search (person)": {"query": {"person": int(asks["id"])}},
        "/v1/commits/page": {"query": {}},
        "/v1/commits/page (words)": {"query": {"q": word}},
        "/v1/commits/one": {"sha": asks["sha"]},
        "/v1/pulls/insight": {"number": 1, "paths": [asks["file"]]},
    }


def every(asks, key):
    found = []
    for q in asks["questions"]:
        if q["kind"] == "gathered":
            continue
        for w in ["all", "1y", "30d"] if q["window"] else [None]:
            found.append((q["path"] + (f" ({w})" if w else ""), "/v1/answer", {"pack": key, "path": q["path"], "params": {**q["params"], **({"window": w} if w else {})}}))
    for name, body in direct(asks).items():
        found.append((name, name.split(" ")[0], {"pack": key, **body}))
    return found
