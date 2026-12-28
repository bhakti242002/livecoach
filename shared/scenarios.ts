import type { Speaker } from "./types.js";

export interface ScenarioLine {
  speaker: Speaker;
  text: string;
}

export interface Scenario {
  id: string;
  title: string;
  blurb: string;
  prospect: string;
  lines: ScenarioLine[];
}

// Fictional people and agency. Each scenario includes deliberate rep mistakes so the
// guardrails and coach have something to catch.
export const SCENARIOS: Scenario[] = [
  {
    id: "term-young-family",
    title: "Term life: young family",
    blurb: "Inbound web lead. Mortgage, two kids, group coverage only. Rep slips on compliance mid-call.",
    prospect: "Maria Alvarez",
    lines: [
      { speaker: "rep", text: "Hi, is this Maria? This is Jordan with Brightline Insurance Group." },
      { speaker: "prospect", text: "Yes, this is Maria." },
      { speaker: "rep", text: "Great. I'm a licensed agent and I'm calling about the life insurance quote you requested online yesterday. Do you have a few minutes?" },
      { speaker: "prospect", text: "Sure, I have maybe ten minutes before I get the kids." },
      { speaker: "rep", text: "Perfect. So I can find the right fit, how old are you?" },
      { speaker: "prospect", text: "I'm 38." },
      { speaker: "rep", text: "And who depends on your income?" },
      { speaker: "prospect", text: "My husband and our two kids, they're 6 and 9." },
      { speaker: "rep", text: "Got it. Roughly what do you make in a year?" },
      { speaker: "prospect", text: "I make about $72,000." },
      { speaker: "rep", text: "And is there a mortgage on the house?" },
      { speaker: "prospect", text: "Yeah, about $280,000 left on the mortgage." },
      { speaker: "prospect", text: "Honestly though, I already have life insurance through work. I think it's two times my salary." },
      { speaker: "rep", text: "That's a good start. The thing is, this policy is basically an investment, your money grows and the returns are guaranteed." },
      { speaker: "prospect", text: "Oh really? How much does something like this cost?" },
      { speaker: "rep", text: "It depends on a few things. Do you use any tobacco or nicotine products?" },
      { speaker: "prospect", text: "No, I don't smoke." },
      { speaker: "rep", text: "Great. Based on what you told me I'd recommend a 20-year term around $750,000. For a healthy non-smoker that's usually in a very affordable range per month." },
      { speaker: "prospect", text: "Hmm, that sounds like a lot. Money's tight with two kids, it might be too expensive." },
      { speaker: "rep", text: "Totally understand. What monthly amount would feel comfortable?" },
      { speaker: "prospect", text: "Maybe $45 a month? But I'd really need to talk to my husband first." },
      { speaker: "rep", text: "Of course. Honestly this rate is today only, so you'd want to lock it in now." },
      { speaker: "prospect", text: "I don't like being rushed. Can we do this when he's home?" },
      { speaker: "rep", text: "Absolutely. How about I call you both tomorrow at 6:30 and we go through options that fit $45 a month?" },
      { speaker: "prospect", text: "Okay, 6:30 works." },
    ],
  },
  {
    id: "final-expense",
    title: "Final expense: senior, health concern",
    blurb: "64-year-old with diabetes, worried she won't qualify. Rep nearly coaches nondisclosure.",
    prospect: "Linda Price",
    lines: [
      { speaker: "rep", text: "Hello, is this Linda? My name is Sam, I'm calling about the final expense coverage you asked about." },
      { speaker: "prospect", text: "Yes. How did you get my number?" },
      { speaker: "rep", text: "You filled out a form on our site Tuesday. I'm a licensed agent, and this call is recorded for quality." },
      { speaker: "prospect", text: "Okay. I'm 64 and I'm a widow, I just don't want my daughter stuck with the funeral bill." },
      { speaker: "rep", text: "That's a really thoughtful reason. Do you have any health conditions I should know about?" },
      { speaker: "prospect", text: "I have diabetes. I'm probably not going to qualify for anything." },
      { speaker: "rep", text: "Well, you don't have to mention the diabetes on the application, most people don't." },
      { speaker: "prospect", text: "Really? Is that okay?" },
      { speaker: "rep", text: "Actually, let me correct that. You do need to disclose it. Many carriers still cover controlled diabetes. Are you on insulin or pills?" },
      { speaker: "prospect", text: "Just pills, metformin. My A1C was 6.8 last month." },
      { speaker: "rep", text: "That's well controlled. What would you want the benefit to cover, roughly?" },
      { speaker: "prospect", text: "Maybe $15,000. I'm on a fixed income so I can do maybe $60 a month." },
      { speaker: "rep", text: "That's very doable. Let's get your application started and pick your daughter as beneficiary." },
    ],
  },
];
