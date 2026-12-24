"use strict";

const DEFAULT_CLINIC_ADDRESS =
  "4th Floor, Ecorb Millinia Tower, Vivek Nagar, Akurdi, PCMC, Pune - 411035";
const DEFAULT_CLINIC_LANDMARK = "Nigdi Flyover, Akurdi, PCMC, Pune";
const DEFAULT_CLINIC_MAPS_URL =
  "https://www.google.com/maps/place/Happy+Morning+Piles+Clinic/@18.6565781,73.7767484,17z/data=!3m1!4b1!4m6!3m5!1s0x3bc2b90e4f574f25:0x69c29867eceb7f56!8m2!3d18.6565781!4d73.7793233!16s%2Fg%2F11zz1m2_ny";
const DEFAULT_CLINIC_PHONE_SPOKEN = "70667, 47811";

function getClinicConfig() {
  return {
    clinicName: process.env.CLINIC_NAME || "Happy Morning Piles Clinic",
    receptionistName: process.env.RECEPTIONIST_NAME || "Apporva Gupta",
    location: process.env.CLINIC_LOCATION || DEFAULT_CLINIC_ADDRESS,
    landmark: process.env.CLINIC_LANDMARK || DEFAULT_CLINIC_LANDMARK,
    googleMapsUrl: process.env.CLINIC_MAPS_URL || DEFAULT_CLINIC_MAPS_URL,
    phone: process.env.CLINIC_PHONE || "+91 70667 47811",
    phoneSpoken: process.env.CLINIC_PHONE_SPOKEN || DEFAULT_CLINIC_PHONE_SPOKEN,
    timings: process.env.CLINIC_TIMINGS || null,
    services: process.env.CLINIC_SERVICES || null,
    consultationFee: process.env.CLINIC_CONSULTATION_FEE || "Rs. 500",
    reportsPolicy: process.env.CLINIC_REPORTS_POLICY || null,
    bookingForOthersAllowed: process.env.CLINIC_BOOK_FOR_OTHERS !== "false",
    emergencyNumber: "112",
    timezone: "Asia/Kolkata",
  };
}

// Verified website facts ONLY (https://happy-morning-piles-clinic.vercel.app/).
// Anything not listed here or in MySQL is treated as unknown.
const CLINIC_KNOWLEDGE = Object.freeze({
  mainDoctor: {
    name: "Dr. Mahesh Shete",
    specialty: "piles and fistula specialist",
  },
  websiteDoctors: [
    { name: "Dr. Sumed Madan", role: "Ayurvedic proctologist" },
    { name: "Dr. Aamer Shaikh", role: "Proctologist and emergency medicine specialist" },
    { name: "Dr. Rushikesh Gaikwad Patil", role: "Proctologist and emergency medicine specialist" },
    { name: "Dr. Shubham Pisal", role: "Consultant proctologist and general physician" },
    { name: "Dr. Saanchi Karanjikar", role: "Neuro physiotherapist" },
  ],
  answers: {
    clinic_identity: {
      en: (c) => `This is ${c.clinicName}, an Ayurvedic injection therapy centre in Akurdi, Pune. You are speaking with ${c.receptionistName}.`,
      hi: (c) => `यह ${c.clinicName} है, अकुर्डी, पुणे में एक आयुर्वेदिक इंजेक्शन थेरेपी सेंटर। मैं ${c.receptionistName} बोल रही हूँ।`,
      mr: (c) => `हे ${c.clinicName} आहे, अकुर्डी, पुणे येथील आयुर्वेदिक इंजेक्शन थेरपी सेंटर. मी ${c.receptionistName} बोलतेय.`,
    },
    location: {
      en: (c) => `Our clinic is on the 4th floor, Ecorb Millinia Tower, Vivek Nagar, Akurdi, PCMC, Pune. It is near the Nigdi flyover.`,
      hi: (c) => `हमारा क्लिनिक 4th floor, Ecorb Millinia Tower, विवेक नगर, अकुर्डी, PCMC, पुणे में है। यह निगडी फ्लाईओवर के पास है।`,
      mr: (c) => `आमचे क्लिनिक 4th floor, Ecorb Millinia Tower, विवेक नगर, अकुर्डी, PCMC, पुणे येथे आहे. हे निगडी फ्लायओव्हर जवळ आहे.`,
    },
    landmark: {
      en: () => `The nearest landmark is Nigdi flyover, Akurdi, PCMC, Pune.`,
      hi: () => `सबसे नज़दीकी लैंडमार्क निगडी फ्लाईओवर, अकुर्डी, PCMC, पुणे है।`,
      mr: () => `जवळचा लँडमार्क निगडी फ्लायओव्हर, अकुर्डी, PCMC, पुणे आहे.`,
    },
    phone: {
      en: (c) => `You can reach the clinic at ${c.phoneSpoken}.`,
      hi: (c) => `आप क्लिनिक से ${c.phoneSpoken} पर संपर्क कर सकते हैं।`,
      mr: (c) => `तुम्ही क्लिनिकशी ${c.phoneSpoken} वर संपर्क साधू शकता.`,
    },
    main_doctor: {
      en: () => `Our main doctor is Dr. Mahesh Shete, a piles and fistula specialist.`,
      hi: () => `हमारे मुख्य डॉक्टर Dr. Mahesh Shete हैं, जो पाइल्स और फिस्टुला विशेषज्ञ हैं।`,
      mr: () => `आमचे मुख्य डॉक्टर Dr. Mahesh Shete आहेत, जे मूळव्याध आणि भगंदर तज्ज्ञ आहेत.`,
    },
    conditions: {
      en: () => `We treat piles, fissure, fistula, pilonidal sinus, and stomach-related ailments using Ayurvedic medicines.`,
      hi: () => `हम आयुर्वेदिक दवाओं से बवासीर, फिशर, भगंदर, पाइलोनाइडल साइनस और पेट से जुड़ी समस्याओं का इलाज करते हैं।`,
      mr: () => `आम्ही आयुर्वेदिक औषधांनी मूळव्याध, फिशर, भगंदर, पायलोनायडल सायनस आणि पोटाशी संबंधित त्रासांवर उपचार करतो.`,
    },
    services: {
      en: () => `We treat piles, fissure, fistula, pilonidal sinus, and stomach-related ailments using Ayurvedic injection therapy and medicines.`,
      hi: () => `हम आयुर्वेदिक इंजेक्शन थेरेपी और दवाओं से बवासीर, फिशर, भगंदर, पाइलोनाइडल साइनस और पेट से जुड़ी समस्याओं का इलाज करते हैं।`,
      mr: () => `आम्ही आयुर्वेदिक इंजेक्शन थेरपी आणि औषधांनी मूळव्याध, फिशर, भगंदर, पायलोनायडल सायनस आणि पोटाशी संबंधित त्रासांवर उपचार करतो.`,
    },
    treatment_how: {
      en: () => `The clinic uses OPD-based Ayurvedic injection therapy given only by registered Ayurvedic practitioners. It takes about twenty minutes.`,
      hi: () => `क्लिनिक में पंजीकृत आयुर्वेदिक डॉक्टरों द्वारा OPD आयुर्वेदिक इंजेक्शन थेरेपी दी जाती है। इस प्रक्रिया में लगभग twenty minutes लगते हैं।`,
      mr: () => `क्लिनिकमध्ये नोंदणीकृत आयुर्वेदिक डॉक्टरांकडून OPD आयुर्वेदिक इंजेक्शन थेरपी दिली जाते. या प्रक्रियेला सुमारे twenty minutes लागतात.`,
    },
    treatment_duration: {
      en: () => `The OPD procedure takes about twenty minutes.`,
      hi: () => `इस OPD प्रक्रिया में लगभग twenty minutes लगते हैं।`,
      mr: () => `या OPD प्रक्रियेला सुमारे twenty minutes लागतात.`,
    },
    admission_bed_rest: {
      en: () => `It is OPD only, with no hospital admission, no hospital stay, and no bed rest needed. You do not need leave from work or hard dietary restrictions.`,
      hi: () => `यह केवल OPD प्रक्रिया है, जिसमें एडमिशन या बेड रेस्ट की ज़रूरत नहीं होती। काम से छुट्टी या सख़्त परहेज़ भी आवश्यक नहीं है।`,
      mr: () => `ही फक्त OPD प्रक्रिया आहे, त्यामुळे अ‍ॅडमिशन किंवा बेड रेस्टची गरज नाही. कामावरून सुट्टी किंवा कडक पथ्यही आवश्यक नाही.`,
    },
    surgery_cuts_laser: {
      en: () => `There are no cuts and no hospital admission; for fistula, there is no surgery, no laser, and no ksharsutra. The clinic describes the treatment as scarless.`,
      hi: () => `इसमें कोई कट या एडमिशन नहीं होता; फिस्टुला के लिए सर्जरी, लेज़र या क्षारसूत्र नहीं किया जाता। क्लिनिक इसे निशान-रहित उपचार बताता है।`,
      mr: () => `यात कोणताही कट किंवा अ‍ॅडमिशन नाही; भगंदरासाठी सर्जरी, लेझर किंवा क्षारसूत्र केले जात नाही. क्लिनिक याला डागविरहित उपचार मानते.`,
    },
    consultation_fee: {
      en: (c) => `The consultation fee shown on the booking page is ${c.consultationFee}.`,
      hi: (c) => `बुकिंग पेज के अनुसार कंसल्टेशन फीस ${c.consultationFee} है।`,
      mr: (c) => `बुकिंग पेजनुसार कन्सल्टेशन फी ${c.consultationFee} आहे.`,
    },
    online_consultation: {
      en: () => `Yes, you can consult in person at our Akurdi clinic or online via Google Meet.`,
      hi: () => `जी हाँ, आप अकुर्डी क्लिनिक में आकर या Google Meet के ज़रिए ऑनलाइन परामर्श ले सकते हैं।`,
      mr: () => `हो, तुम्ही अकुर्डी क्लिनिकमध्ये येऊन किंवा Google Meet द्वारे ऑनलाइन सल्ला घेऊ शकता.`,
    },
    reports_policy: {
      en: () => `Please bring earlier prescriptions, reports or scans, your current medicines list, and notes on when symptoms started. A family member may accompany you.`,
      hi: () => `कृपया पुराने प्रिस्क्रिप्शन, रिपोर्ट या स्कैन, चालू दवाओं की सूची और लक्षण कब शुरू हुए इसकी जानकारी लाएँ। परिवार का सदस्य साथ आ सकता है।`,
      mr: () => `कृपया जुनी प्रिस्क्रिप्शन, रिपोर्ट किंवा स्कॅन, चालू औषधांची यादी आणि लक्षणे कधी सुरू झाली याची माहिती आणा. कुटुंबातील सदस्य सोबत येऊ शकतात.`,
    },
    prescription_delivery: {
      en: () => `After your visit, the prescription is sent to your email and WhatsApp.`,
      hi: () => `आपकी विज़िट के बाद प्रिस्क्रिप्शन आपके ईमेल और WhatsApp पर भेजा जाता है।`,
      mr: () => `तुमच्या भेटीनंतर प्रिस्क्रिप्शन तुमच्या ईमेल आणि WhatsApp वर पाठवले जाते.`,
    },
    privacy: {
      en: () => `The examination is private, and your details are used only for the appointment.`,
      hi: () => `जाँच पूरी तरह निजी होती है, और आपकी जानकारी केवल अपॉइंटमेंट के लिए उपयोग की जाती है।`,
      mr: () => `तपासणी पूर्णपणे खाजगी असते आणि तुमची माहिती फक्त अपॉइंटमेंटसाठीच वापरली जाते.`,
    },
    booking_for_others: {
      en: (c) =>
        c.bookingForOthersAllowed
          ? `Yes, you can book an appointment for a family member or someone else. A family member may also accompany the patient.`
          : `Appointments need to be booked directly for the patient.`,
      hi: (c) =>
        c.bookingForOthersAllowed
          ? `जी हाँ, आप परिवार के सदस्य या किसी और के लिए भी अपॉइंटमेंट बुक कर सकते हैं।`
          : `अपॉइंटमेंट केवल मरीज़ के लिए सीधे बुक किया जा सकता है।`,
      mr: (c) =>
        c.bookingForOthersAllowed
          ? `हो, तुम्ही कुटुंबातील सदस्यासाठी किंवा इतर कोणासाठीही अपॉइंटमेंट बुक करू शकता.`
          : `अपॉइंटमेंट फक्त रुग्णासाठी थेट बुक करता येते.`,
    },
    medical_advice: {
      en: () => `The doctor will need to examine you to say that, because rectal bleeding and similar symptoms can have other causes. I can help you book an appointment.`,
      hi: () => `यह बताने के लिए डॉक्टर को जाँच करनी होगी, क्योंकि ऐसे लक्षणों के अन्य कारण भी हो सकते हैं। मैं आपका अपॉइंटमेंट बुक करने में मदद कर सकती हूँ।`,
      mr: () => `हे सांगण्यासाठी डॉक्टरांना तपासणी करावी लागेल, कारण अशा लक्षणांची इतर कारणेही असू शकतात. मी तुम्हाला अपॉइंटमेंट बुक करून देऊ शकते.`,
    },
    unknown_clinic_info: {
      en: (c) => `I do not have that detail on file. Please contact the clinic directly at ${c.phoneSpoken}.`,
      hi: (c) => `मेरे पास यह जानकारी उपलब्ध नहीं है। कृपया क्लिनिक से ${c.phoneSpoken} पर संपर्क करें।`,
      mr: (c) => `माझ्याकडे ही माहिती उपलब्ध नाही. कृपया क्लिनिकशी ${c.phoneSpoken} वर संपर्क साधा.`,
    },
    repeat_offer: {
      en: () => `I just shared that detail. Shall I repeat it?`,
      hi: () => `मैंने यह जानकारी अभी बताई है। क्या मैं फिर से दोहराऊँ?`,
      mr: () => `मी ही माहिती आत्ताच सांगितली आहे. पुन्हा सांगू का?`,
    },
  },
});

function pickLangKey(languageCode = "en-IN") {
  const s = String(languageCode || "en-IN").toLowerCase();
  if (s.startsWith("hi")) return "hi";
  if (s.startsWith("mr")) return "mr";
  return "en";
}

function getClinicKnowledgeAnswer(topic, languageCode = "en-IN") {
  const cfg = getClinicConfig();
  const lang = pickLangKey(languageCode);
  const entry = CLINIC_KNOWLEDGE.answers[topic];
  if (!entry) return null;
  const fn = entry[lang] || entry.en;
  return fn(cfg);
}

function detectDoctorDataMismatches(dbDoctors = []) {
  const mismatches = [];
  const dbByLower = new Map(
    (Array.isArray(dbDoctors) ? dbDoctors : []).map((d) => [
      String(d.name || "").trim().toLowerCase(),
      d,
    ])
  );

  // Main doctor listed on website vs DB
  if (!dbByLower.has(CLINIC_KNOWLEDGE.mainDoctor.name.toLowerCase())) {
    mismatches.push({
      type: "missing_in_db",
      doctor: CLINIC_KNOWLEDGE.mainDoctor.name,
      source: "website_main_doctor",
    });
  }

  for (const wDoc of CLINIC_KNOWLEDGE.websiteDoctors) {
    if (!dbByLower.has(wDoc.name.toLowerCase())) {
      mismatches.push({
        type: "missing_in_db",
        doctor: wDoc.name,
        source: "website_booking_page",
      });
    }
  }

  const websiteNames = new Set(
    [CLINIC_KNOWLEDGE.mainDoctor.name, ...CLINIC_KNOWLEDGE.websiteDoctors.map((d) => d.name)].map(
      (n) => n.toLowerCase()
    )
  );
  for (const d of dbDoctors) {
    if (d.is_active && !websiteNames.has(String(d.name || "").trim().toLowerCase())) {
      mismatches.push({
        type: "only_in_db",
        doctor: d.name,
        doctorId: d.id,
        source: "mysql_doctors",
      });
    }
  }

  return mismatches;
}

module.exports = {
  getClinicConfig,
  CLINIC_KNOWLEDGE,
  getClinicKnowledgeAnswer,
  detectDoctorDataMismatches,
};
