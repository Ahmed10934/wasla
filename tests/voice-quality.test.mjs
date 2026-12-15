import assert from 'node:assert/strict';
import test from 'node:test';
import { assessClip } from '../js/voice-quality.js';
const seconds10 = (...pattern) => Array.from({length:200}, (_,i)=>pattern[i%pattern.length]);
const quiet = {level:0.003,band:0.002};
const syllable = {level:0.065,band:0.048};
const lowBandNoise = {level:0.045,band:0.002};
const silence = {level:0,band:0};
const sentence = seconds10(quiet,quiet,syllable,syllable,syllable,syllable,quiet,quiet);
test('short clips do not pass',()=>assert.equal(assessClip(4000,sentence).reason,'verifTooShortOnly'));
test('missing or unreliable audio analysis does not pass',()=>assert.equal(assessClip(10000,[]).ok,false));
test('silence and near-silence do not pass',()=>{
 for (const sample of [quiet,silence]) assert.equal(assessClip(10000,seconds10(sample)).reason,'verifTooQuiet');
});
test('steady tone, low-band noise, short isolated sound and mostly silent clip do not pass',()=>{
 for (const samples of [seconds10(syllable),seconds10(lowBandNoise,lowBandNoise,lowBandNoise,quiet),seconds10(syllable,quiet,quiet,quiet),[...Array(176).fill(quiet),...Array(24).fill(syllable)]]) assert.equal(assessClip(10000,samples).ok,false);
});
test('speech-like signal with sufficient duration and variation passes the local quality check',()=>assert.equal(assessClip(10000,sentence).ok,true));
