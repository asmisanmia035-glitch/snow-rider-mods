// This build's lit scenery shader already exports world position from its
// vertex stage as vs_TEXCOORD2. Use it in the matching fragment stage.
(() => {
    const glAPI = window.WebGL2RenderingContext?.prototype;
    if (!glAPI) return;
    const scene = document.getElementById("gameContainer");
    const material = `
in highp vec3 vs_TEXCOORD2;
uniform vec2 sledTheme; // mode and rainbow phase
vec3 sceneryColour(vec3 base, vec3 p) {
    float light = clamp(dot(base, vec3(0.299, 0.587, 0.114)), 0.0, 1.25);
    vec2 uv = p.xz + p.y * vec2(0.49, 0.71);
    if (sledTheme.x < 1.5) {
        float hue = dot(uv, vec2(0.043, 0.026)) + sledTheme.y;
        vec3 pigment = 0.55 + 0.45 * cos(6.28318 * (hue + vec3(0.0, 0.667, 0.333)));
        return mix(base, pigment * (0.17 + 0.85 * light), 0.9);
    }
    float ribbon = sin(uv.x * 0.52 + uv.y * 0.23 + 2.4 * sin(uv.y * 0.14));
    vec3 cloud = mix(vec3(0.21, 0.09, 0.46), vec3(0.11, 0.75, 0.85),
                     smoothstep(0.35, 1.0, sin(uv.y * 0.36 - uv.x * 0.25)));
    vec3 nebula = mix(vec3(0.055, 0.07, 0.21), cloud, smoothstep(-0.8, 0.95, ribbon));
    vec2 grid = uv * 2.4;
    vec2 cell = floor(grid);
    float seed = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    vec2 center = 0.2 + 0.6 * vec2(seed, fract(seed * 37.7));
    float aa = max(fwidth(grid.x), fwidth(grid.y));
    float star = (1.0 - smoothstep(0.035, 0.095 + aa, distance(fract(grid), center)))
                 * step(0.68, seed) * (1.0 - smoothstep(0.1, 0.5, aa));
    return nebula * (0.35 + 0.83 * light) + base * 0.1 + vec3(0.9, 0.92, 1.0) * star;
}
`;
    const shaderSource = glAPI.shaderSource;
    glAPI.shaderSource = function(shader, source) {
        if (scene.contains(this.canvas) && source.includes("dot(vs_TEXCOORD1.xyz, _WorldSpaceLightPos0.xyz)")
            && source.includes("texture(_MainTex, vs_TEXCOORD0.xy)") && source.includes("SV_Target0.w = 1.0;")) {
            source = source.replace("u_xlat16_1.xyz = texture(_MainTex, vs_TEXCOORD0.xy).xyz;", `
                u_xlat16_1.xyz = texture(_MainTex, vs_TEXCOORD0.xy).xyz;
                // Northstar mesh faces carry their enamel and metal indices in UV.x.
                if (vs_TEXCOORD0.x >= 8.0 && vs_TEXCOORD0.x < 13.0) {
                    float band = floor(vs_TEXCOORD0.x) - 8.0;
                    u_xlat16_1.xyz = band < 1.0 ? vec3(.045,.10,.19) : band < 2.0 ? vec3(.035,.40,.43)
                        : band < 3.0 ? vec3(1.,.68,.24) : band < 4.0 ? vec3(.08,.78,.79) : vec3(1.,.92,.63);
                }`).replace("void main()", material + "\nvoid main()")
                .replace("SV_Target0.w = 1.0;", "if (sledTheme.x > 0.5) SV_Target0.rgb = sceneryColour(SV_Target0.rgb, vs_TEXCOORD2);\n    SV_Target0.w = 1.0;");
        }
        return shaderSource.call(this, shader, source);
    };
    const useProgram = glAPI.useProgram;
    const uniforms = new WeakMap();
    glAPI.useProgram = function(program) {
        useProgram.call(this, program);
        if (!program || !scene.contains(this.canvas)) return;
        if (!uniforms.has(program)) uniforms.set(program, this.getUniformLocation(program, "sledTheme"));
        const location = uniforms.get(program);
        if (location) {
            const lens = scene.dataset.lens;
            const mode = lens === "rainbow" ? 1 : lens === "galaxy" ? 2 : 0;
            this.uniform2f(location, mode, (performance.now() % 18000) / 18000);
        }
    };
})();
