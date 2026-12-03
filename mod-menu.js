(() => {
    const byId = id => document.getElementById(id);
    const menu = byId("mods");
    const fields = menu.querySelector("fieldset");
    const keys = new Set();
    let original = null;

    let view = "choose-role";
    let generation = 0;
    const legacyMax = 2147483647n;
    let currentRun;
    let recordedRun;
    let previousLow = 0n;
    let carry = 0n;
    const recordKey = "sled-wide-best";
    function readRecord() {
        const text = localStorage.getItem(recordKey);
        return /^\d+$/.test(text || "") ? BigInt(text) : 0n;
    }
    let wideBest = readRecord();

    let sleighKey;
    let ridingNorthstar = false;
    const transfer = "northstar-next-ride";
    const sleighButton = byId("founder-sleigh");
    window.startSnowRider = async start => {
        const encoded = sessionStorage.getItem(transfer);
        sessionStorage.removeItem(transfer);
        if (encoded) {
            try {
                const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
                const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
                const response = await fetch("northstar.bin");
                if (!response.ok) throw Error("Asset unavailable");
                const bytes = new Uint8Array(await response.arrayBuffer());
                const bundle = new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM", iv:bytes.subarray(0,12)}, key, bytes.subarray(12)));
                const process = UnityLoader.processDataJob;
                UnityLoader.processDataJob = function(module, job) {
                    const create = module.FS_createDataFile;
                    module.FS_createDataFile = function(path, name, data, ...flags) {
                        return create.call(this, path, name, path === "data.unity3d" ? bundle : data, ...flags);
                    };
                    try { return process(module, job); }
                    finally { module.FS_createDataFile = create; }
                };
                ridingNorthstar = true;
                showView("founder");
            } catch {
                menu.showModal();
                byId("sleigh-status").textContent = "Northstar could not load. Unlock Founder to try again.";
            }
        }
        start();
    };
    sleighButton.onclick = () => {
        if (view !== "founder") return;
        if (!ridingNorthstar && sleighKey) sessionStorage.setItem(transfer, sleighKey);
        location.reload();
    };

    function inPanel() { return view === "standard" || view === "founder"; }

    function showView(next) {
        if (ridingNorthstar && next !== "founder") { location.reload(); return; }
        if (next !== "founder") sleighKey = null;
        sleighButton.hidden = next !== "founder";
        sleighButton.textContent = ridingNorthstar ? "Unequip Northstar · restarts game" : "Equip Northstar · restarts game";
        byId("sleigh-status").textContent = "";
        generation++;
        view = next;
        menu.dataset.view = next;
        byId("founder-badge").hidden = next !== "founder";
        byId("tools").hidden = !inPanel();
        byId("pause-session").hidden = next !== "founder";
        for (const id of ["choose-role", "unlock"]) byId(id).hidden = id !== next;
        byId("change-role").hidden = next === "choose-role";
        byId("mods-title").textContent = {standard:"Standard", founder:"Founder", unlock:"Founder access", "choose-role":"Choose a panel"}[next];
        byId("code").value = "";
        byId("code-status").textContent = "";
        byId("points").value = "1";
        byId("shield").checked = false;
        byId("goggles").value = "none";
        original = null;
        sync();
        if (next === "unlock") byId("code").focus();
    }
    byId("standard-role").onclick = () => showView("standard");
    byId("founder-role").onclick = () => showView("unlock");
    byId("change-role").onclick = () => showView("choose-role");
    byId("unlock").onsubmit = async event => {
        event.preventDefault();
        if (view !== "unlock") return;
        const attempt = ++generation;
        const encoder = new TextEncoder();
        try {
            const key = await crypto.subtle.importKey("raw", encoder.encode(byId("code").value), "PBKDF2", false, ["deriveBits"]);
            const bits = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", iterations:150000,
                salt:encoder.encode("07945a8c02d3387008b478e19f1da297")}, key, 256);
            if (attempt !== generation || !menu.open) return;
            const hash = Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, "0")).join("");
            if (hash === "7165f219510a574e64a5c06e3fc677e5801e424ae30805cf3a08698554b9dadf") {
                const raw = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", iterations:250000,
                    salt:Uint8Array.from("b3ca2d8c7ecd91122b6a0f17ee912cef".match(/../g), x => parseInt(x,16))}, key, 256);
                if (attempt !== generation || !menu.open) return;
                sleighKey = btoa(String.fromCharCode(...new Uint8Array(raw)));
                showView("founder");
            }
            else {
                byId("code-status").textContent = "Incorrect passcode.";
                byId("code").select();
            }
        } catch {
            if (attempt === generation) byId("code-status").textContent = "Unable to check the passcode. Open the HTTPS game link.";
        }
    };

    function sync() {
        const engine = window.gameInstance?.Module?.asm;
        if (!engine?.godMode) return;
        const held = keys.has("ShiftLeft") || keys.has("ShiftRight");
        engine.godMode.value = Number((held && !menu.open) || (inPanel() && byId("shield").checked));
        const preset = byId("points").selectedOptions[0];
        engine.scoreMultiplier.value = inPanel() ? Number(preset.value) : 1;
        engine.speedMultiplier.value = inPanel() ? Number(preset.dataset.speed) : 1;
        const heap = window.gameInstance.Module.HEAP32;
        const statics = heap[(heap[3362936 / 4] + 92) / 4];
        const phase = statics && heap[(statics + 40) / 4];
        byId("floor-hint").hidden = phase !== 2 || !engine.onRecoveryFloor.value;
        // The native counter supplies the low word. Carry into a JS BigInt so
        // the displayed total can grow past the native word size as well.
        const low = BigInt.asUintN(64, engine.runScore.value);
        if (currentRun !== engine.runId.value) {
            currentRun = engine.runId.value;
            carry = 0n;
        } else if (low < previousLow) carry += 1n << 64n;
        previousLow = low;
        const total = carry + low;
        const hud = byId("large-score");
        hud.hidden = total < 10000n || (phase !== 2 && phase !== 3);
        if (!hud.hidden) hud.textContent = "Score " + total.toLocaleString("en-US");
        if (phase === 3 && recordedRun !== currentRun && total > legacyMax && total > wideBest) {
            recordedRun = currentRun;
            wideBest = total > readRecord() ? total : readRecord();
            localStorage.setItem(recordKey, wideBest.toString());
        }
        const scene = byId("gameContainer");
        const lens = inPanel() ? byId("goggles").value : "none";
        if (scene.dataset.lens !== lens) scene.dataset.lens = lens;
        if (inPanel() && menu.open) {
            byId("saves").textContent = "Crashes saved · " + engine.crashSaves.value;
            if (!original) loadStats();
        }
    }

    function prefs() {
        const module = window.gameInstance?.Module;
        const heap = module?.HEAP32;
        const engine = module?.asm;
        // Wait for GameControl and its wallet-changed event in the loaded scene.
        const klass = heap?.[3362936 / 4];
        const statics = klass && heap[(klass + 92) / 4];
        if (!engine?.getGifts || !statics || !heap[(statics + 80) / 4]) return null;
        // Resolve the same managed string literals used by UpdateScore and get_plays.
        engine.initializeMetadata(heap[849484 / 4]);
        const plays = engine.getPlays(0);
        const bestKey = heap[3441048 / 4];
        const playsKey = heap[3441228 / 4];
        if (!bestKey || !playsKey) return null;
        return {engine, bestKey, playsKey, plays};
    }

    function loadStats() {
        const p = prefs();
        fields.disabled = !p;
        if (!p) { byId("status").textContent = "Waiting for the game…"; return; }
        original = {gifts:p.engine.getGifts(0), plays:p.plays, best:(wideBest > legacyMax ? wideBest : p.engine.getPreference(p.bestKey, 0)).toString()};
        for (const [id, value] of Object.entries(original)) {
            byId(id).value = value;
            byId(id).setCustomValidity("");
        }
        byId("status").textContent = "";
    }

    for (const field of fields.querySelectorAll("input")) {
        field.addEventListener("focus", () => field.select());
        field.addEventListener("input", () => field.setCustomValidity(
            /^\d+$/.test(field.value) && field.id !== "best" && BigInt(field.value) > 2147483646n
                ? "Enter a smaller value." : ""));
    }
    byId("stats").addEventListener("submit", event => {
        event.preventDefault();
        if (!inPanel() || !original || !fields.form.reportValidity()) return;
        const p = prefs();
        if (!p) return;
        // Only write edited fields. Normal play can change another stat while the menu is open.
        const value = id => Number(byId(id).value);
        if (value("gifts") !== original.gifts) p.engine.setGifts(value("gifts"), 0);
        if (value("plays") !== original.plays) p.engine.setPreference(p.playsKey, value("plays"), 0);
        if (byId("best").value !== original.best) {
            const best = BigInt(byId("best").value);
            wideBest = best > legacyMax ? best : 0n;
            localStorage.setItem(recordKey, wideBest.toString());
            p.engine.setPreference(p.bestKey, Number(best > legacyMax ? legacyMax : best), 0);
        }
        p.engine.savePreferences(0);
        loadStats();
        byId("status").textContent = "Stats saved";
    });
    menu.addEventListener("change", sync);
    byId("close-mods").onclick = () => menu.close();
    menu.addEventListener("close", () => {
        if (view === "unlock") showView("choose-role");
        original = null;
        document.querySelector("canvas")?.focus();
        sync();
    });

    const pauseDialog = byId("paused");
    byId("pause-session").onclick = () => {
        const module = window.gameInstance?.Module;
        if (view !== "founder" || !module?.asm?.godMode || !module.pauseMainLoop) return;
        module.pauseMainLoop();
        menu.close();
        pauseDialog.showModal();
    };
    byId("resume-session").onclick = () => pauseDialog.close();
    pauseDialog.addEventListener("close", () => {
        window.gameInstance.Module.resumeMainLoop();
        document.querySelector("canvas")?.focus();
    });

    function handleKey(event) {
        const {code} = event;
        if (pauseDialog.open || event.ctrlKey || event.altKey || event.metaKey) return;
        if (code === "KeyR" && event.target !== byId("code")) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.type === "keydown" && !event.repeat) {
                if (menu.open) menu.close();
                else menu.showModal();
            }
        } else if (code === "ShiftLeft" || code === "ShiftRight") {
            if (event.type === "keydown") keys.add(code);
            else keys.delete(code);
        } else return;
        sync();
    }
    function clearKeys() { keys.clear(); sync(); }
    window.addEventListener("keydown", handleKey, true);
    window.addEventListener("keyup", handleKey, true);
    // Keep Unity's keyboard listener from cancelling native text editing.
    for (const type of ["keydown", "keypress", "keyup"]) {
        window.addEventListener(type, event => {
            if (menu.open && menu.contains(event.target)) event.stopImmediatePropagation();
        }, true);
    }
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", () => { if (document.hidden) clearKeys(); });
    showView("choose-role");
    setInterval(sync, 250);
})();
