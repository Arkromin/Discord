/*
 * Discord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Code source du worklet audio, chargé par le processus de rendu via un Blob URL
// (les AudioWorklet s'exécutent dans un contexte séparé qui ne peut pas importer de modules TS).
// Déplace légèrement la hauteur de la voix en temps réel par une technique de grains superposés
// (pas de transformée de Fourier, donc léger, au prix de quelques artefacts sur les réglages extrêmes).
export const PITCH_WORKLET_SOURCE = `
class VcPitchShiftProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [{ name: "pitch", defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: "a-rate" }];
    }

    constructor() {
        super();
        this.bufSize = Math.max(sampleRate, 4096);
        this.buf = new Float32Array(this.bufSize);
        this.writeIdx = 0;
        this.grain = Math.floor(sampleRate * 0.08);
        this.posA = 0;
        this.posB = this.grain / 2;
    }

    process(inputs, outputs, parameters) {
        const input = inputs[0] && inputs[0][0];
        const output = outputs[0] && outputs[0][0];
        if (!input || !output) return true;

        const pitchParam = parameters.pitch;
        const buf = this.buf;
        const bufSize = this.bufSize;
        const grain = this.grain;

        for (let i = 0; i < output.length; i++) {
            const pitch = pitchParam.length > 1 ? pitchParam[i] : pitchParam[0];

            buf[this.writeIdx] = input[i] || 0;
            this.writeIdx = (this.writeIdx + 1) % bufSize;

            this.posA += pitch;
            this.posB += pitch;
            if (this.posA >= grain) this.posA -= grain;
            if (this.posB >= grain) this.posB -= grain;

            const readA = (this.writeIdx - grain + Math.floor(this.posA) + bufSize * 4) % bufSize;
            const readB = (this.writeIdx - grain + Math.floor(this.posB) + bufSize * 4) % bufSize;

            const wA = 1 - Math.abs((this.posA / grain) * 2 - 1);
            const wB = 1 - Math.abs((this.posB / grain) * 2 - 1);
            const wSum = wA + wB || 1;

            output[i] = (buf[readA] * wA + buf[readB] * wB) / wSum;
        }
        return true;
    }
}

registerProcessor("vc-pitch-shift", VcPitchShiftProcessor);
`;
