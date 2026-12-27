#[test]
fn search_refreshes_per_workspace_and_ignores_removed_files() {
    let (_temp, s) = setup();
    let (_other, t) = setup();
    let find = |s: &Server, q: &str| {
        s.call("search", &json!({"query":q})).unwrap()["hits"]
            .as_array()
            .unwrap()
            .len()
    };
    let raw = s.read("board.md").unwrap();
    assert_eq!(find(&s, "source"), 1);
    let modified = raw.replace(
        "Source",
        &format!(
            "{}<span style=\"color: red\">Desobediência</span>\nDesobediência",
            "longo ".repeat(150)
        ),
    );
    fs::write(s.workspace.root().join("board.md"), &modified).unwrap();
    let hits = s.call("search", &json!({"query":"desobediencia"})).unwrap();
    assert_eq!(hits["hits"].as_array().unwrap().len(), 1);
    assert!(hits["hits"][0]["text"]
        .as_str()
        .unwrap()
        .contains("Desobediência"));
    assert_eq!(find(&s, "source"), 0);
    assert_eq!(find(&t, "source"), 1);
    assert_eq!(find(&s, "444"), 0);
    s.workspace.write_text("sub/board.md", &modified).unwrap();
    assert_eq!(find(&s, "desobediencia"), 2);
    let pg = s
        .call("search", &json!({"query":"desobediencia","limit":1}))
        .unwrap();
    assert_eq!(pg["nextOffset"], 1);
    fs::rename(
        s.workspace.root().join("sub"),
        s.workspace.root().join(".trash"),
    )
    .unwrap();
    assert_eq!(find(&s, "desobediencia"), 1);
}
#[test]
fn markers_delta_projection_and_map() {
    let (_temp, mut s) = setup();
    let info = s
        .call(
            "read_space",
            &json!({"space":"","summary":true,"track":true}),
        )
        .unwrap();
    let rev = &info["revision"];
    for (kind, text) in [("tag", "no"), ("rating", "99")] {
        let invalid = json!({"space":"","revision":rev,"type":kind,"markdown":text});
        assert!(s.call("create_card", &invalid).is_err());
        assert!(s.call("edit_canvas",&json!({"space":"","revision":rev,"operations":[{"op":"create","type":kind,"markdown":text}]})).is_err());
    }
    s.call(
        "create_card",
        &json!({"space":"","revision":rev,"type":"tag","markdown":"#boa\n@Aurora"}),
    )
    .unwrap();
    let changes = s
        .call("read_changes", &json!({"space":"","revision":rev}))
        .unwrap();
    assert_eq!(changes["changes"][0]["change"], "added");
    let id = &changes["changes"][0]["id"];
    assert_eq!(
        &s.call("search", &json!({"query":"aurora","block":"mention"}))
            .unwrap()["hits"][0]["id"],
        id
    );
    let list = s
        .call("read_space", &json!({"space":"","fields":"type"}))
        .unwrap();
    assert_eq!(list["cards"][0].as_object().unwrap().len(), 2);
    let region = s
        .call(
            "read_region",
            &json!({"space":"","x":444,"y":650,"w":80,"h":50,"type":"note"}),
        )
        .unwrap();
    assert_eq!(region["cards"][0]["id"], "c_start");
    let map = call(&mut s, "render_space", json!({"space":"","maxEdge":200}));
    assert_eq!(map["result"]["content"][0]["mimeType"], "image/png");
    assert!(s
        .call(
            "put_canvas_audio",
            &json!({"extension":"wav","base64":"YWJj"})
        )
        .is_err());
    assert_eq!(
        s.call("read_changes", &json!({"space":"","revision":"unknown"}))
            .unwrap()["resyncRequired"],
        true
    );
}

#[test]
fn saved_models_roundtrip_and_revisions() {
    let (_root, mut server) = setup();
    let raw = server.read("board.md").unwrap().replace(
        "w=120 h=72",
        "w=240 h=150 color=pink borderColor=#112233 groupId=q",
    );
    let raw=format!("{raw}\n::: card id=b type=note x=800 y=640 w=260 h=180 groupId=q\nNeighbor\n:::\n\n::: card id=edge type=arrow from=c_start to=b\n:::\n\n::: card id=z type=text x=100 y=120 w=400 h=190 color=blue\nKeep me\n:::\n");
    server.workspace.write_text("board.md", &raw).unwrap();
    let mut rev = revision(&raw);
    for mode in ["size", "style", "blocks"] {
        let save = call(
            &mut server,
            "manage_model",
            json!({"action":"save","kind":mode,"ids":"c_start","title":"Example","space":"","revision":rev}),
        );
        let item = &save["result"]["structuredContent"];
        let id = &item["id"];
        assert!(id.is_string(), "{save}");
        let read = server
            .call("read_model", &json!({"id":id,"full":true}))
            .unwrap();
        if mode != "blocks" {
            assert!(!read.to_string().contains("Source"))
        }
        let mut args =
            json!({"action":"rename","title":"Novo","id":id,"modelRevision":item["modelRevision"]});
        let updated = server.call("manage_model", &args).unwrap();
        assert!(server.call("manage_model", &args).is_err());
        args["modelRevision"] = updated["modelRevision"].clone();
        args["action"] = json!("pin");
        server.call("manage_model", &args).unwrap();
        let list = server
            .call("list_models", &json!({"category":"pinned"}))
            .unwrap();
        assert_eq!(list["models"][0]["title"], "Novo");
        args["action"] = json!("apply");
        args["space"] = json!("");
        args["ids"] = json!("z");
        args["revision"] = json!(rev);
        let result = server.call("manage_model", &args).unwrap();
        assert!(server.call("manage_model", &args).is_err());
        rev = result["revision"].as_str().unwrap().to_string();
        let z = server
            .call("read_card", &json!({"space":"","id":"z"}))
            .unwrap();
        assert_eq!(z["attributes"]["w"], "240");
        assert_eq!(z["markdown"], "Keep me");
        assert_eq!(
            z["attributes"]["color"],
            if mode == "size" { "blue" } else { "pink" }
        );
        if mode == "blocks" {
            let ids = result["ids"].as_array().unwrap();
            assert_eq!(ids.len(), 3);
            let edge = server
                .call("read_card", &json!({"space":"","id":ids[2]}))
                .unwrap();
            assert_eq!(edge["attributes"]["from"], ids[0]);
            assert_eq!(edge["attributes"]["to"], ids[1]);
        }
        assert_eq!(
            server
                .call("list_models", &json!({"category":"recent"}))
                .unwrap()["models"][0]["uses"],
            1
        );
        args["action"] = json!("unpin");
        server.call("manage_model", &args).unwrap();
        args["action"] = json!("trash");
        server.call("manage_model", &args).unwrap();
        assert!(server.call("read_model", &json!({"id":id})).is_err());
    }
    assert!(server
        .call("read_model", &json!({"id":"../board"}))
        .is_err());
}
#[test]
fn model_pin_cap_and_readonly() {
    let (_root, mut s) = setup();
    let rev = revision(&s.read("board.md").unwrap());
    for i in 0..7 {
        let item = s
            .call(
                "manage_model",
                &json!({"action":"save","space":"","ids":"c_start","title":"Size","revision":rev}),
            )
            .unwrap();
        let pin=s.call("manage_model",&json!({"action":"pin","id":item["id"],"modelRevision":item["modelRevision"],"position":0}));
        assert_eq!(pin.is_ok(), i < 6);
    }
    assert_eq!(
        s.call("list_models", &json!({"category":"pinned"}))
            .unwrap()["total"],
        6
    );
    s.workspace.write_text(ACCESS_FILE, "read-only").unwrap();
    let reply = call(
        &mut s,
        "manage_model",
        json!({"action":"save","space":"","ids":"c_start","title":"No","revision":rev}),
    );
    assert_eq!(reply["error"]["code"], -32040);
    assert_eq!(
        call(&mut s, "list_models", json!({}))["result"]["structuredContent"]["total"],
        7
    );
}

#[test]
fn saved_model_local_assets_follow_copies() {
    let (_root, s) = setup();
    let mut raw = s.read("board.md").unwrap();
    raw.push_str("\n::: card id=old type=image src=assets/test.png x=4 y=8 w=120 h=140\n:::\n");
    s.workspace.write_text("board.md", &raw).unwrap();
    s.workspace
        .write_bytes("assets/test.png", b"sample")
        .unwrap();
    let model=s.call("manage_model",&json!({"action":"save","title":"Old","space":"","revision":revision(&raw),"ids":"old"})).unwrap();
    s.workspace.remove_file("assets/test.png").unwrap();
    let result=s.call("manage_model",&json!({"action":"apply","id":model["id"],"modelRevision":model["modelRevision"],"space":"","revision":revision(&raw)})).unwrap();
    let copy = s
        .call("read_card", &json!({"space":"","id":result["ids"][0]}))
        .unwrap();
    assert_eq!(
        s.workspace
            .read_bytes(copy["attributes"]["src"].as_str().unwrap())
            .unwrap(),
        b"sample"
    );
}
