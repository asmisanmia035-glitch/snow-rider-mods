// The upstream release ships IL2CPP WebAssembly. Apply these edits to its
// decompressed module before Unity instantiates it. Offsets refer to that build.
function patchSnowRider(binary) {
    const bytes = new Uint8Array(binary);
    if (bytes.length !== 23827632) throw Error("Unexpected Snow Rider build");
    const edits = [];
    function edit(offset, before, after) {
        if (!before.every((byte, i) => bytes[offset + i] === byte)) {
            throw Error("Incompatible game build at " + offset);
        }
        edits.push({offset, before, after});
    }
    function unsigned(value) {
        const result = [];
        do {
            const digit = value & 127;
            value >>>= 7;
            result.push(value ? digit | 128 : digit);
        } while (value);
        return result;
    }
    function resize(offset, original, delta) {
        edit(offset, unsigned(original), unsigned(original + delta));
    }
    // Seven imported globals precede ten defined globals.
    const god = 17, multiplier = 18, saves = 19, distancePoints = 20, speed = 21, floor = 22, total = 23, runId = 24;
    const globals = [0, 1, 0, 0, 1, 0].flatMap(initial => [0x7f, 1, 0x41, initial, 0x0b]);
    globals.push(0x7e, 1, 0x42, 0, 0x0b); // mutable i64 run total
    globals.push(0x7f, 1, 0x41, 0, 0x0b);
    resize(0x14f1d, 51, globals.length);
    resize(0x14f1e, 10, 8);
    edit(0x14f51, [], globals);
    // Native functions from this build: GameControl wallet and plays getters,
    // wallet setter (also refreshes the HUD), and Unity's integer preferences.
    const bindings = [
        ["godMode", 3, god], ["scoreMultiplier", 3, multiplier], ["crashSaves", 3, saves],
        ["speedMultiplier", 3, speed], ["onRecoveryFloor", 3, floor], ["runScore", 3, total], ["runId", 3, runId],
        ["getGifts", 0, 25603], ["setGifts", 0, 25604], ["getPlays", 0, 25736],
        ["getPreference", 0, 46438], ["setPreference", 0, 46435],
        ["savePreferences", 0, 46445], ["initializeMetadata", 0, 64223]
    ];
    const exports = bindings.flatMap(([name, kind, index]) =>
        [name.length, ...new TextEncoder().encode(name), kind, ...unsigned(index)]);
    resize(0x14f52, 0x3dad, exports.length);
    resize(0x14f54, 548, bindings.length);
    edit(0x18d01, [], exports);

    // PlayerControl.Collision has just confirmed a lethal raycast here.
    // Count the save and return before it broadcasts the game-over event.
    const shield = [0x23, god, 0x04, 0x40, 0x23, saves, 0x41, 1, 0x6a,
        0x24, saves, 0x0f, 0x0b];
    const collision = 11556691;
    const deathBranch = [0x10, 0xb0, 0xcb, 1, 4, 0x40];
    edit(collision + 38, deathBranch, [...deathBranch, ...shield]);
    resize(collision - 1, 106, shield.length);

    // PlayerControl.Update ends the run for y < -10 or y > 10. Gate only
    // the upper comparison; continue normal movement and stack cleanup.
    const upperLimit = [0x43, 0, 0, 0x20, 0x41, 0x5e]; // f32.const 10; f32.gt
    const unlessShielded = [0x23, god, 0x45, 0x71]; // && !godMode
    edit(11554945, upperLimit, [...upperLimit, ...unlessShielded]);
    resize(11554700, 328, unlessShielded.length);

    const f32 = value => [0x43, ...new Uint8Array(new Float32Array([value]).buffer)];
    // SledgePoint.U is about to commit localPosition. Clamp the contact
    // point, clear its downward velocity, and use Unity's normal grounded flag.
    const setPosition = [0x20, 6, 0x20, 2, 0x41, 0, 0x10, 0x82, 0xdd, 3];
    const land = [0x20, 2, 0x2a, 2, 4, ...f32(-2), 0x5f, 0x24, floor,
        0x23, floor, 0x04, 0x40,
        0x20, 2, ...f32(-2), 0x38, 2, 4,
        0x20, 0, ...f32(0), 0x38, 2, 116,
        0x20, 0, 0x41, 1, 0x3a, 0, 124, 0x0b];
    edit(15529828, setPosition, [...land, ...setPosition]);
    resize(15528440, 1401, land.length);
    // Jump starts from the sampled world position. On the recovery floor
    // lift that starting position onto the course before applying the jump.
    const getPosition = [0x10, 0xfc, 0xdc, 3];
    const recover = [0x23, floor, 0x04, 0x40, 0x20, 3, ...f32(0.8), 0x38, 2, 4,
        0x41, 0, 0x24, floor, 0x0b];
    edit(15530081, getPosition, [...getPosition, ...recover]);
    resize(15529958, 402, recover.length);

    // PlayScore.AddScore adds this value to the distance score.
    const score = 11553101;
    const scoreBody = bytes.subarray(score, score + 253);
    const add = [0x28, 2, 36, 0x41, 1, 0x6a, 0x36, 2, 36];
    const at = scoreBody.findIndex((_, i) => add.every((v, j) => v === scoreBody[i+j]));
    if (at < 0) throw Error("Score instruction missing");
    // The native speed curve also reads the score. Feed it the unboosted
    // point count so a million-point award doesn't launch the sled.
    const resetDistance = [0x41, 0, 0x24, distancePoints, 0x41, 0, 0x24, floor, 0x42, 0, 0x24, total,
        0x23, runId, 0x41, 1, 0x6a, 0x24, runId];
    const zeroScore = [0x41, 0, 0x36, 2, 36];
    edit(11534999, zeroScore, [...zeroScore, ...resetDistance]);
    resize(11534831, 204, resetDistance.length);
    edit(11556052, [0x28, 2, 36], [0x1a, 0x23, distancePoints]);
    // Scale the velocity that Position uses to build this frame's displacement.
    // Keep the stored velocity at its natural value so switching is immediate.
    const readVelocity = [0x20, 0, 0x2a, 2, 60];
    const scaleVelocity = [0x23, speed, 0xb2, 0x94]; // global.get; f32.convert_i32_s; f32.mul
    edit(11556358, readVelocity, [...readVelocity, ...scaleVelocity]);
    resize(11555919, 755, scaleVelocity.length);
    const tick = [0x23, total, 0x23, multiplier, 0xad, 0x7c, 0x24, total,
        0x23, distancePoints, 0x41, 1, 0x6a, 0x24, distancePoints];
    // Widen before adding, then saturate at the game's signed 32-bit maximum.
    const award = [0xb7, 0x23, multiplier, 0xb7, 0xa0, 0xfc, 2];
    const oldAward = [0x41, 1, 0x6a];
    edit(score + at + 3, oldAward, [...tick, ...award]);
    const scoreGrowth = tick.length + award.length - oldAward.length;
    resize(score - 2, 253, scoreGrowth);
    // The fixed-width Unity labels clip long totals. Above four digits hand
    // presentation to the wide HUD and give the old label System.String.Empty.
    const oldText = [0x20, 0, 0x28, 2, 92, 0x41, 36, 0x6a, 0x41, 0, 0x10, ...unsigned(41839)];
    const wideText = [0x20, 0, 0x28, 2, 92, 0x28, 2, 36, 0x41, 0x90, 0xce, 0, // i32.const 10000 (signed LEB)
        0x4f, 0x04, 0x7f, 0x41, ...unsigned(3347796), 0x28, 2, 0, 0x28, 2, 92, 0x28, 2, 0,
        0x05, ...oldText, 0x0b];
    const textGrowth = wideText.length - oldText.length;
    for (const [body, size, prefix] of [[11552968, 131, 2], [15548797, 120, 1]]) {
        edit(body + size - 5 - oldText.length, oldText, wideText);
        resize(body - prefix, size, textGrowth);
    }
    // Include function-size prefixes when a modified body crosses 127 bytes.
    const codeGrowth = edits.filter(e => e.offset > 0x6bb82)
        .reduce((bytesAdded, e) => bytesAdded + e.after.length - e.before.length, 0);
    resize(0x6bb82, 0x1382b5a, codeGrowth);

    edits.sort((a,b) => a.offset - b.offset);
    const output = new Uint8Array(bytes.length + edits.reduce((n,e) =>
        n + e.after.length - e.before.length, 0));
    let source = 0, destination = 0;
    for (const e of edits) {
        output.set(bytes.subarray(source, e.offset), destination);
        destination += e.offset - source;
        output.set(e.after, destination);
        destination += e.after.length;
        source = e.offset + e.before.length;
    }
    output.set(bytes.subarray(source), destination);
    return output;
}
UnityLoader.processWasmCodeJob = function(module, job) {
    module.wasmBinary = patchSnowRider(UnityLoader.Job.result(module, "downloadWasmCode"));
    job.complete();
};
