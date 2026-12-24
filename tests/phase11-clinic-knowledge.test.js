"use strict";

const assert = require("assert");
const clinic = require("../src/config/clinic");
const bookingNlu = require("../src/voice/bookingNlu");

async function runTests() {
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed++;
    console.log(`PASS ${passed}: ${name}`);
  };

  // 1. Canonical clinic name & config
  await check("Clinic name defaults to Happy Morning Piles Clinic with grouped spoken phone", async () => {
    const cfg = clinic.getClinicConfig();
    assert.strictEqual(cfg.clinicName, "Happy Morning Piles Clinic");
    assert.strictEqual(cfg.phoneSpoken, "70667, 47811");
    assert.strictEqual(cfg.consultationFee, "Rs. 500");
    assert.strictEqual(cfg.emergencyNumber, "112");
  });

  // 2. Deterministic topic detection across EN, HI, MR, Hinglish
  await check("Detects all Phase 11 clinic topics deterministically", async () => {
    const cases = [
      ["Where is the clinic?", "location"],
      ["Location bhejo", "location"],
      ["पत्ता काय आहे?", "location"],
      ["क्लिनिक कहाँ है?", "location"],
      ["What is the landmark?", "landmark"],
      ["What is your clinic phone number?", "phone"],
      ["Who is the main doctor?", "main_doctor"],
      ["Which doctors are available?", "doctors"],
      ["What is the consultation fee?", "consultation_fee"],
      ["फीस कितनी है?", "consultation_fee"],
      ["Do you have online consultation?", "online_consultation"],
      ["Do I need hospital admission or bed rest?", "admission_bed_rest"],
      ["Is it painful? Is there surgery or laser?", "surgery_cuts_laser"],
      ["How long does the procedure take?", "treatment_duration"],
      ["How does the treatment work?", "treatment_how"],
      ["What should I bring for my first visit?", "reports_policy"],
      ["How will I get my prescription?", "prescription_delivery"],
      ["Is the examination private?", "privacy"],
      ["Can I book for another person?", "booking_for_others"],
      ["Who is speaking?", "clinic_identity"],
      ["What is the cost of treatment?", "unknown_clinic_info"],
      ["Do you have parking?", "unknown_clinic_info"],
      ["Is insurance accepted?", "unknown_clinic_info"],
      ["I have bleeding, is it piles?", "medical_advice"],
    ];
    for (const [query, expected] of cases) {
      assert.strictEqual(
        bookingNlu.detectEnquiryTopic(query),
        expected,
        `Query "${query}" expected topic "${expected}"`
      );
    }
  });

  // 3. Verified multilingual answers (en, hi, mr) stay brief and grounded
  await check("Multilingual answers (en/hi/mr) exist for every Phase 11 topic and never call self AI", async () => {
    const topics = Object.keys(clinic.CLINIC_KNOWLEDGE.answers);
    for (const topic of topics) {
      for (const lang of ["en-IN", "hi-IN", "mr-IN"]) {
        const ans = clinic.getClinicKnowledgeAnswer(topic, lang);
        assert.ok(typeof ans === "string" && ans.length > 5, `Missing ${topic}/${lang}`);
        assert.ok(!/\b(i am an ai|chatbot|ai assistant)\b/i.test(ans), `Forbidden AI phrase in ${topic}/${lang}`);
      }
    }
  });

  // 4. Unknown info gives clinic number 70667, 47811 and never guesses
  await check("Unknown clinic topics return phone number without guessing", async () => {
    const en = clinic.getClinicKnowledgeAnswer("unknown_clinic_info", "en-IN");
    const hi = clinic.getClinicKnowledgeAnswer("unknown_clinic_info", "hi-IN");
    const mr = clinic.getClinicKnowledgeAnswer("unknown_clinic_info", "mr-IN");
    assert.ok(en.includes("70667, 47811"));
    assert.ok(hi.includes("70667, 47811"));
    assert.ok(mr.includes("70667, 47811"));
  });

  // 5. Medical safety: no diagnosis, recommends examination + booking
  await check("Medical safety answer refuses diagnosis and offers booking", async () => {
    const en = clinic.getClinicKnowledgeAnswer("medical_advice", "en-IN");
    assert.ok(/examine you/i.test(en));
    assert.ok(/book an appointment/i.test(en));
  });

  // 6. Mixed utterance: name + fee
  await check("Mixed utterance extracts patient name AND detects consultation_fee topic", async () => {
    const text = "My name is Rahul Sharma, what is the fee?";
    const topic = bookingNlu.detectClinicQuestionInUtterance(text);
    const entities = bookingNlu.extractMultiFieldEntities(text, "2026-12-24", []);
    assert.strictEqual(topic, "consultation_fee");
    assert.strictEqual(entities.patientName, "Rahul Sharma");
  });

  // 7. Clinic question during confirmation must NOT parse as YES
  await check("Clinic question during confirmation does not return YES", async () => {
    assert.notStrictEqual(bookingNlu.parseConfirmationIntent("What is the consultation fee?"), "YES");
    assert.notStrictEqual(bookingNlu.parseConfirmationIntent("Where is the clinic?"), "YES");
    assert.notStrictEqual(bookingNlu.parseConfirmationIntent("Do I need admission?"), "YES");
  });

  // 8. Doctor data mismatch detector catches website vs MySQL differences
  await check("detectDoctorDataMismatches flags Dr. Mahesh Shete (missing in DB) and Dr. Priya Deshmukh (only in DB)", async () => {
    const dbDoctors = [
      { id: 3, name: "Dr. Rushikesh Gaikwad Patil", is_active: 1 },
      { id: 4, name: "Dr. Sumed Madan", is_active: 1 },
      { id: 5, name: "Dr. Aamer Shaikh", is_active: 1 },
      { id: 6, name: "Dr. Shubham Pisal", is_active: 1 },
      { id: 7, name: "Dr. Saanchi Karanjikar", is_active: 1 },
      { id: 8, name: "Dr. Priya Deshmukh", is_active: 1 },
    ];
    const mismatches = clinic.detectDoctorDataMismatches(dbDoctors);
    assert.ok(mismatches.some((m) => m.type === "missing_in_db" && m.doctor === "Dr. Mahesh Shete"));
    assert.ok(mismatches.some((m) => m.type === "only_in_db" && m.doctor === "Dr. Priya Deshmukh"));
  });

  // 9. Out-of-scope guardrail remains intact
  await check("Out-of-scope guardrail still blocks unrelated questions", async () => {
    assert.strictEqual(bookingNlu.isOutOfScopeQuestion("Who won the cricket match yesterday?"), true);
    assert.strictEqual(bookingNlu.isOutOfScopeQuestion("Where is your clinic?"), false);
  });

  // 10. Emergency detection stops routine booking
  await check("Emergency bleeding/pain routes to EMERGENCY", async () => {
    const rec = bookingNlu.recommendDoctorsForIssue("I have severe bleeding and chest pain", [
      { id: 3, name: "Dr. Rushikesh Gaikwad Patil", specialization: "Proctology", is_active: 1 },
    ]);
    assert.strictEqual(rec.emergencyConcern, true);
  });

  console.log(`\nPHASE11_PASSED=${passed}/10`);
}

runTests().catch((err) => {
  console.error("PHASE11_TEST_FAILED:", err);
  process.exit(1);
});
