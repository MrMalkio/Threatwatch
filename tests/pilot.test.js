import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { Review } from "../pilot/review.js";
import { verifyAdvisory } from "../pilot/feed.js";
import { day } from "../src/core/reports.js";

const host = "www.example.com";
const actor = {id:"fixture", cluster:"one", eligible:true};
const issue = {host,kind:"Report",category:"Fake verification",note:"test only"};

test("private moderation is idempotent, reversible and separate from public aggregates", () => {
  const review = new Review();
  const id = review.receive(actor,issue,0);
  assert.equal(review.receive(actor,issue,1), id);
  assert.equal(review.lookup(host,1).risk.value,"unknown");
  assert.throws(() => review.decide(id,"verified","spam"));
  review.decide(id,"verified","independent review");
  assert.equal(review.lookup(host,1).risk.value,"high");
  assert.doesNotMatch(JSON.stringify(review.lookup(host,1)), /fixture|test only/);
  review.decide(id,"disputed","appeal");
  assert.equal(review.lookup(host,1).risk.value,"unknown");
  assert.equal(review.audit.length,2);
  review.revoke(actor.id);
  assert.deepEqual(review.inspect(host),[]);
});

test("correlated votes count once, expire and never reduce risk", () => {
  const review = new Review();
  for (let i=0;i<15;i++) {
    const vote = {host,kind:"Feedback",category:"Playback worked",note:""};
    const id = review.receive({...actor,id:String(i)}, vote, i);
    review.decide(id,"verified","independent review");
  }
  const data = review.lookup(host,20);
  assert.equal(data.availability.samples,1);
  assert.equal(data.risk.value,"unknown");
  assert.equal(data.experience.samples,0);
  assert.equal(review.lookup(host,91*day).availability.samples,0);
  assert.equal(review.lookup("example.com",20).availability.samples,0);
});

test("advisories reject malformed, stale, unsigned, revoked, tampered or permissive data", () => {
  const pair = generateKeyPairSync("ed25519");
  const next = generateKeyPairSync("ed25519");
  const keys = new Map([["A", pair.publicKey],["B",next.publicKey]]);
  const base = {key:"A",host,revision:2,issued:0,expires:day,state:"disputed",recommendation:"strict"};
  function check(patch, signer = pair, tamper = false) {
    const bytes = Buffer.from(JSON.stringify({...base,...patch}));
    const sig = signer ? sign(null,bytes,signer.privateKey) : null;
    if (tamper) sig[0] ^= 1;
    return verifyAdvisory(bytes,sig,keys,1,100);
  }
  assert.equal(check({}).state,"disputed");
  for (const patch of [{revision:1},{issued:101},{expires:100},{expires:9*day},{host:"co.uk"},
    {allow:["example.com"]},{recommendation:"normal"},{state:"x".repeat(5000)}]) assert.throws(() => check(patch));
  assert.throws(() => check({},null));
  assert.throws(() => check({},pair,true));
  keys.delete("A");
  assert.throws(() => check({}));
  assert.equal(check({key:"B"},next).revision,2);
});

test("vetting holds historical, stale, disputed and merely reachable candidates", async () => {
  const { reviewCandidate } = await import("../pilot/vetting.js");
  const record = {host,role:"source",evidence:["brief-1","review-2"],observed:1,retest:day,
    ownership:"confirmed",availability:"landing",risk:"elevated",status:"reviewed",mode:"strict"};
  assert.equal(reviewCandidate(record,10),"profile review");
  for (const patch of [{status:"historical"},{risk:"unknown"},{status:"disputed"},{ownership:"unknown"},
    {evidence:["one","one"]},{retest:10}]) assert.equal(reviewCandidate({...record,...patch},10),"hold");
  assert.throws(() => reviewCandidate({...record,url:"private"},10));
});
