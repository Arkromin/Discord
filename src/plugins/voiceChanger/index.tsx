/*
 * Discord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";

import { changeListeners, settings } from "./settings";
import { PITCH_WORKLET_SOURCE } from "./worklet";

interface Graph {
    ctx: AudioContext;
    pitchNode: AudioWorkletNode;
    wetGain: GainNode;
    dryGain: GainNode;
    shaper: WaveShaperNode;
    monitorGain: GainNode;
    outputTrack: MediaStreamTrack;
    inputTrack: MediaStreamTrack;
}

const graphs = new Set<Graph>();
let moduleUrl: string | null = null;
let origGetUserMedia: typeof navigator.mediaDevices.getUserMedia | null = null;

// Courbe de distorsion classique (formule générique, pas de code tiers)
function distortionCurve(amount: number) {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
}

async function ensureModule(ctx: AudioContext) {
    if (!moduleUrl) {
        const blob = new Blob([PITCH_WORKLET_SOURCE], { type: "application/javascript" });
        moduleUrl = URL.createObjectURL(blob);
    }
    await ctx.audioWorklet.addModule(moduleUrl);
}

function applySettings(graph: Graph) {
    const { enabled, pitch, ringMod, distortion, hearSelf } = settings.store;
    // Si désactivé en cours d'appel, on revient le plus près possible d'une voix normale :
    // on ne peut pas redonner à Discord le flux micro brut d'origine une fois l'appel démarré
    // (il faudrait quitter puis rejoindre le salon vocal pour repartir d'un flux non modifié).
    const ratio = enabled ? 2 ** (pitch / 12) : 1;
    const wantRing = enabled && ringMod;
    const wantDistortion = enabled && distortion;
    const now = graph.ctx.currentTime;

    graph.pitchNode.parameters.get("pitch")?.setTargetAtTime(ratio, now, 0.02);
    graph.wetGain.gain.setTargetAtTime(wantRing ? 1 : 0, now, 0.02);
    graph.dryGain.gain.setTargetAtTime(wantRing ? 0 : 1, now, 0.02);
    graph.shaper.curve = wantDistortion ? distortionCurve(35) : null;
    graph.monitorGain.gain.setTargetAtTime(hearSelf ? 1 : 0, now, 0.02);
}

function cleanup(graph: Graph) {
    if (!graphs.has(graph)) return;
    graphs.delete(graph);

    try { graph.inputTrack.stop(); } catch { /* déjà arrêté */ }
    try { graph.ctx.close(); } catch { /* déjà fermé */ }
}

async function buildGraph(inputTrack: MediaStreamTrack): Promise<Graph> {
    const ctx = new AudioContext();
    await ensureModule(ctx);

    const source = ctx.createMediaStreamSource(new MediaStream([inputTrack]));
    const pitchNode = new AudioWorkletNode(ctx, "vc-pitch-shift", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });

    // Chaîne robot : la voix module en anneau une oscillation (effet métallique)
    const ringOsc = ctx.createOscillator();
    ringOsc.frequency.value = 45;
    ringOsc.start();

    const ringModGain = ctx.createGain();
    ringModGain.gain.value = 0;
    ringOsc.connect(ringModGain.gain);
    pitchNode.connect(ringModGain);

    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0;
    pitchNode.connect(dryGain);
    ringModGain.connect(wetGain);

    const merged = ctx.createGain();
    dryGain.connect(merged);
    wetGain.connect(merged);

    const shaper = ctx.createWaveShaper();
    shaper.oversample = "2x";
    merged.connect(shaper);

    const dest = ctx.createMediaStreamDestination();
    shaper.connect(dest);

    const monitorGain = ctx.createGain();
    monitorGain.gain.value = 0;
    shaper.connect(monitorGain);
    monitorGain.connect(ctx.destination);

    source.connect(pitchNode);

    const outputTrack = dest.stream.getAudioTracks()[0];
    outputTrack.addEventListener("ended", () => cleanup(graph));
    inputTrack.addEventListener("ended", () => cleanup(graph));

    const graph: Graph = { ctx, pitchNode, wetGain, dryGain, shaper, monitorGain, outputTrack, inputTrack };
    graphs.add(graph);
    applySettings(graph);

    return graph;
}

async function processStream(inputStream: MediaStream): Promise<MediaStream> {
    const audioTrack = inputStream.getAudioTracks()[0];
    if (!audioTrack) return inputStream;

    const graph = await buildGraph(audioTrack);
    return new MediaStream([graph.outputTrack, ...inputStream.getVideoTracks()]);
}

function patchGetUserMedia() {
    if (origGetUserMedia) return;
    origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

    navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const stream = await origGetUserMedia!(constraints);
        if (!settings.store.enabled || !constraints?.audio) return stream;

        try {
            return await processStream(stream);
        } catch (e) {
            console.error("[VoiceChanger] voix non modifiée, erreur :", e);
            return stream;
        }
    };
}

function unpatchGetUserMedia() {
    if (origGetUserMedia) {
        navigator.mediaDevices.getUserMedia = origGetUserMedia;
        origGetUserMedia = null;
    }
}

function onSettingsChange() {
    graphs.forEach(applySettings);
}

export default definePlugin({
    name: "VoiceChanger",
    description: "Modifie ta voix dans les appels vocaux : hauteur réglable (grave/aigu) et quelques effets (robot, monstre). Traitement fait chez toi, avant l'envoi.",
    authors: [Devs.Arkromin],
    settings,

    start() {
        patchGetUserMedia();
        changeListeners.add(onSettingsChange);
    },

    stop() {
        unpatchGetUserMedia();
        changeListeners.delete(onSettingsChange);
        [...graphs].forEach(cleanup);
    }
});
