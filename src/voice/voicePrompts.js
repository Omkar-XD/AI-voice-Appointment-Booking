function getLangKey(languageCode = "en-IN") {
  const code = String(languageCode || "en-IN");
  if (code.startsWith("mr")) return "mr";
  if (code.startsWith("hi")) return "hi";
  return "en";
}

function getLocalizedPrompt(key, languageCode = "en-IN", params = {}) {
  const lang = getLangKey(languageCode);

  const dict = {
    en: {
      startProfileAskName: () =>
        "Sure, I can help you book an appointment. Before we continue, we will first build your profile. Please tell me the patient's full name.",
      askPatientName: () => "Please tell me the patient's full name.",
      retryPatientName: () =>
        "I'm sorry, I couldn't clearly understand the patient's name. Could you please repeat the patient's full name?",
      askPatientAge: () => "Thank you. May I know the patient's age?",
      askPatientAgePending: () => "May I know the patient's age?",
      retryPatientAge: () =>
        "Sorry, I couldn't clearly understand the patient's age. Could you please repeat it?",
      askPhoneSelection: () =>
        "Would you like to register using your current calling number or a new phone number?",
      askNewPhoneNumber: () =>
        "Please tell me the phone number you would like to register.",
      callerPhoneUnavailable: () =>
        "The calling number could not be identified. Please tell me the phone number you would like to register.",
      confirmNewPhoneDigits: ({ digits }) =>
        `Let me repeat your number: ${digits}. Is that correct?`,
      confirmCorrectedPhone: ({ digits }) =>
        `Thank you for correcting me. Is your number ${digits}?`,
      reaskPhoneSlowly: () =>
        "I couldn't clearly understand the mobile number. Could you please say the 10 digits slowly, one by one?",
      askHealthIssue: () =>
        "May I know what health issue the patient is experiencing?",
      askHealthIssueAfterPhone: () =>
        "Thank you. May I know what health issue the patient is experiencing?",
      retryHealthIssue: () =>
        "I'm sorry, I couldn't understand the health concern clearly. Could you please explain it once again?",
      recommendDoctorAskDate: ({ doctorName, specText, daysText }) =>
        `For that, I recommend Dr. ${doctorName}${specText}. Dr. ${doctorName} is available on ${daysText}. What date would you like to book your appointment?`,
      askDate: () => "What date would you like to book your appointment?",
      retryDate: () =>
        "I'm sorry, I didn't catch the appointment date clearly. Could you say a specific date, like tomorrow or the day after tomorrow?",
      pastDate: () =>
        "That date is in the past. Please tell me a future appointment date, such as tomorrow or a specific date.",
      noSlotsWithNextDate: ({ doctorName, requestedDate, nextDate }) =>
        `I'm sorry, Dr. ${doctorName} is unavailable on ${requestedDate}. The next available appointment is on ${nextDate}. Would you like me to check the available times for that date?`,
      noSlots: ({ doctorName, requestedDate }) =>
        `I'm sorry, Dr. ${doctorName} has no available slots on ${requestedDate}. Please choose another date, or say if you want another doctor.`,
      askTimeSlot: ({ doctorName, date, slots }) =>
        `Dr. ${doctorName} is available on ${date} at ${slots}. Which time would you prefer?`,
      askPeriodSlots: ({ period, slots }) =>
        `Available ${period} slots are: ${slots}. Which time would you prefer?`,
      noPeriodSlots: ({ period, slots }) =>
        `Sorry, no ${period} slots are available on that date. Available slots are: ${slots}. Which time would you prefer?`,
      retryTimeSlot: ({ slots }) =>
        `That time is not available. Available slots are: ${slots}. Please pick one of these times.`,
      confirmBookingExisting: ({ name, agePart, doctorName, date, time, issuePart }) =>
        `Let me confirm your appointment details. The patient's name is ${name}${agePart}. The appointment is with Dr. ${doctorName} on ${date}, at ${time}${issuePart}. Shall I go ahead and book this appointment?`,
      confirmBookingNew: ({ name, agePart, phone, doctorName, date, time, issuePart }) =>
        `Let me confirm your appointment details. The patient's name is ${name}${agePart}, and the registered phone number is ${phone}. Your appointment is with Dr. ${doctorName} on ${date}, at ${time}${issuePart}. Shall I go ahead and book this appointment?`,
      repeatBookingConfirm: () =>
        "Please say yes to confirm this appointment, or no if you want to change the doctor, date, or time.",
      askWhatToChange: () =>
        "Okay, would you like to change the doctor, the date, or the time?",
      bookingSuccess: ({ namePart, date, time, doctorName }) =>
        `Your appointment${namePart} is confirmed with Dr. ${doctorName} on ${date} at ${time}. Is there anything else about the clinic I can help you with?`,
      postActionFollowUp: () =>
        "Is there anything else about the clinic I can help you with?",
      postActionGoodbye: () =>
        "Thank you for calling Happy Morning Clinic. Have a good day. Goodbye!",
      bookingSuccessWithCode: ({ bookingCode }) =>
        `Your appointment has been successfully booked. Your booking reference is ${bookingCode}. Please note this ID down. An SMS confirmation will be sent to your registered mobile number. You will need this reference if you want to reschedule or cancel your appointment. Would you like me to repeat your booking reference?`,
      repeatBookingCode: ({ spokenCode }) =>
        `Your booking reference is ${spokenCode} Is there anything else about the clinic I can help you with?`,
      askBookingCode: () =>
        "May I have your six-character booking reference?",
      askRescheduleBookingCode: () =>
        "Sure, I can help you reschedule your appointment. Could you please tell me the six-character booking ID you received when booking your appointment?",
      askCancelBookingCode: () =>
        "Sure, I can help you cancel your appointment. Could you please tell me your six-character booking ID?",
      confirmPatientNameForBookingId: ({ patientName }) =>
        `I found an appointment under the name ${patientName}. Is that correct?`,
      rescheduleCurrentDetails: ({ doctorName, date, time }) =>
        `Thank you for confirming. Your current appointment is with Dr. ${doctorName} on ${date} at ${time}. What date would you prefer?`,
      altVerifyAskPhone: () =>
        "Sorry about that. Could you please provide your registered mobile number and full name so I can verify your appointment?",
      altVerifyAskName: () =>
        "Thank you. Now please tell me your registered full name.",
      altVerifyFailed: () =>
        "I could not verify your details for this booking ID. Please contact Happy Morning Clinic staff directly for assistance.",
      bookingCodeNotFound: () =>
        "I could not find an appointment with that booking reference. Please check it and tell me again.",
      bookingCodeCancelled: ({ bookingCode }) =>
        `The appointment with booking reference ${bookingCode} has already been cancelled. Is there anything else I can help you with?`,
      confirmAppointmentOwner: ({ patientName }) =>
        `I found an appointment associated with ${patientName}. Is this your appointment?`,
      askCancellationReason: () =>
        "May I know the reason for cancelling your appointment?",
      cancelSuccessWithCode: ({ bookingCode }) =>
        `Your appointment with booking reference ${bookingCode} has been cancelled successfully. Is there anything else about the clinic I can help you with?`,
      rescheduleSuccessWithCode: ({ doctorName, newDate, newTime, bookingCode }) =>
        `Your appointment with Dr. ${doctorName} has been rescheduled to ${newDate} at ${newTime}. Your booking reference remains ${bookingCode}. Is there anything else about the clinic I can help you with?`,
      bookingRejected: () =>
        "Certainly. No appointment has been booked. Thank you for calling Happy Morning Clinic.",
      bookingFailed: () =>
        "Sorry, I could not complete your appointment booking due to a system issue. Your appointment was not booked. Please contact the clinic directly.",
      outOfScope: ({ pending }) =>
        pending
          ? `I'm sorry, I can only help with information and services related to Happy Morning Clinic. Would you like to continue with your appointment? ${pending}`
          : "I'm sorry, I can only help with information and services related to Happy Morning Clinic. Would you like to continue with your appointment?",
      outOfScopeFollowUp: ({ pending }) =>
        pending
          ? `I can only assist with Happy Morning Clinic appointments and clinic information. ${pending}`
          : "I can only assist with Happy Morning Clinic appointments and clinic information. How may I help you with your visit?",
      clinicReportsPolicy: () =>
        "If you have any previous medical reports or prescriptions, please bring them along for the doctor's reference, though they are not mandatory for a consultation.",
      clinicBookingForOthers: () =>
        "Yes, you can certainly book an appointment for another person. You will just need to share the patient's name, age, and mobile number.",
      clinicFeeNotOnFile: ({ clinicName }) =>
        `I do not have the exact consultation fee on file right now. Please confirm the fee directly with ${clinicName} at the reception desk.`,
      correctionAcknowledged: () => "Got it, I have updated that detail.",
      emergencyAdvice: () =>
        "This sounds like a medical emergency. Please call India's emergency number 112 immediately or go to the nearest hospital emergency department right away. Thank you.",
      clarifyIntent: () =>
        "Could you please tell me a bit more about how I can help you today — for example, booking a visit, changing or cancelling an appointment, or asking about the clinic?",
      unsupportedLanguage: ({ requestedLanguage, supportedList }) =>
        `I'm sorry, I am currently unable to speak in ${requestedLanguage}. I can assist you in ${supportedList}. Which of those would you prefer?`,
      enquiryFollowUp: () =>
        "Is there anything else I can help you with, or would you like to book an appointment?",
      noApptsToReschedule: () =>
        "You don't have any upcoming appointments to reschedule. Would you like to book a new appointment instead?",
      noApptsToCancel: () =>
        "You don't have any upcoming appointments to cancel. How else may I help you today?",
      reschedulePickAppt: ({ list }) =>
        `Please tell me the number of the appointment you want to reschedule: ${list}.`,
      rescheduleAskDate: ({ doctorName }) =>
        `Certainly, let's reschedule your appointment with Dr. ${doctorName}. What new date would you prefer?`,
      rescheduleRetryDate: () =>
        "Please tell me a valid future date for rescheduling, such as tomorrow or Friday.",
      rescheduleNoSlots: ({ date }) =>
        `I'm sorry, no slots are available on ${date}. Please choose another date.`,
      rescheduleAskTime: ({ date, slots }) =>
        `Available times on ${date} are: ${slots}. Which time would you prefer?`,
      rescheduleRetryTime: ({ slots }) =>
        `That time is not available. Please choose one of: ${slots}.`,
      rescheduleConfirm: ({ doctorName, oldDate, oldTime, newDate, newTime }) =>
        `Please confirm rescheduling your appointment with Dr. ${doctorName} from ${oldDate} at ${oldTime} to ${newDate} at ${newTime}. Should I confirm this change?`,
      rescheduleChangeDate: () => "Okay, what new date would you prefer instead?",
      rescheduleRepeatConfirm: () =>
        "Please say yes to confirm rescheduling, or no to choose a different date.",
      rescheduleSuccess: ({ doctorName, newDate, newTime }) =>
        `Your appointment with Dr. ${doctorName} has been rescheduled to ${newDate} at ${newTime}. Is there anything else about the clinic I can help you with?`,
      rescheduleConflict: () =>
        "Sorry, that slot was just taken. Please choose another available time.",
      rescheduleFailed: () =>
        "I'm sorry, but I'm unable to complete this rescheduling request over the call. Please contact Happy Morning Clinic directly for assistance. Thank you for calling. Have a good day.",
      cancelPickAppt: ({ list }) =>
        `Please tell me the number of the appointment you want to cancel: ${list}.`,
      cancelConfirm: ({ doctorName, date, time }) =>
        `Please confirm cancelling your appointment with Dr. ${doctorName} on ${date} at ${time}. Should I go ahead and cancel it?`,
      cancelNotCancelled: () =>
        "Okay, your appointment has not been cancelled. Is there anything else I can help you with?",
      cancelRepeatConfirm: () =>
        "Please say yes to confirm cancellation, or no to keep the appointment.",
      cancelSuccess: ({ doctorName, date }) =>
        `Your appointment with Dr. ${doctorName} on ${date} has been cancelled. Is there anything else about the clinic I can help you with?`,
      cancelFailed: () =>
        "I'm sorry, but I'm unable to complete this cancellation request over the call. Please contact Happy Morning Clinic directly for assistance. Thank you for calling. Have a good day.",
      askSpellName: () =>
        "I'm sorry, I couldn't hear the registered name clearly. Could you please spell your registered name letter by letter?",
      confirmSpelledName: ({ spelled }) =>
        `Just to confirm, is the registered name spelled ${spelled}? Please say yes or no.`,
      repeatSpelledConfirm: () =>
        "Please say yes if that spelling is correct, or no to spell the name again.",
      verificationFallback: () =>
        "I'm sorry, I could not verify the registered name clearly. Please contact Happy Morning Clinic directly so our staff can assist you. Thank you for calling. Have a good day.",
      didntCatch: () => "Sorry, I didn't catch that.",
      silenceReprompt: () => "Hello, are you still there? I am listening.",
      silenceGoodbye: () =>
        "It seems you may not be able to respond right now. Please call us again whenever convenient. Thank you for contacting Happy Morning Clinic.",
      identityMismatchAskRegisteredName: ({ name }) =>
        `Thank you, I understood ${name}, however that does not match the name registered with this mobile number. Please tell me the exact full name registered with the clinic, or say if you want to verify with another mobile number.`,
      identityMismatchSameName: ({ name }) =>
        `I already checked ${name}, and it does not match the registered name for this number. Please tell me a different registered name, or say if you want to use another mobile number.`,
    },

    hi: {
      startProfileAskName: () =>
        "जी बिल्कुल, मैं अपॉइंटमेंट बुक करने में आपकी मदद कर सकती हूँ। आगे बढ़ने से पहले, हम सबसे पहले आपकी प्रोफ़ाइल बनाएँगे। कृपया मरीज़ का पूरा नाम बताइए।",
      askPatientName: () => "कृपया मरीज़ का पूरा नाम बताइए।",
      retryPatientName: () =>
        "माफ़ कीजिए, मुझे मरीज़ का नाम ठीक से समझ नहीं आया। कृपया मरीज़ का पूरा नाम दोबारा बताइए।",
      askPatientAge: () => "धन्यवाद। मरीज़ की उम्र कितनी है?",
      askPatientAgePending: () => "मरीज़ की उम्र कितनी है?",
      retryPatientAge: () =>
        "माफ़ कीजिए, मुझे मरीज़ की उम्र ठीक से समझ नहीं आई। कृपया दोबारा बताइए।",
      askPhoneSelection: () =>
        "क्या आप अभी जिस नंबर से कॉल कर रहे हैं उसी से रजिस्टर करना चाहते हैं, या कोई नया फोन नंबर देना चाहते हैं?",
      askNewPhoneNumber: () =>
        "कृपया वह 10 अंकों का फोन नंबर बताइए जिसे आप रजिस्टर करना चाहते हैं।",
      callerPhoneUnavailable: () =>
        "आपका कॉलिंग नंबर पहचाना नहीं जा सका। कृपया वह फोन नंबर बताइए जिसे आप रजिस्टर करना चाहते हैं।",
      confirmNewPhoneDigits: ({ digits }) =>
        `पुष्टि के लिए आपका नंबर दोहराती हूँ: ${digits}। क्या यह सही है?`,
      confirmCorrectedPhone: ({ digits }) =>
        `सुधार के लिए धन्यवाद। क्या आपका नंबर ${digits} है?`,
      reaskPhoneSlowly: () =>
        "मुझे मोबाइल नंबर ठीक से समझ नहीं आया। कृपया 10 अंक धीरे-धीरे, एक-एक करके बताइए।",
      askHealthIssue: () => "मरीज़ को क्या स्वास्थ्य समस्या या तकलीफ हो रही है?",
      askHealthIssueAfterPhone: () =>
        "धन्यवाद। मरीज़ को क्या स्वास्थ्य समस्या या तकलीफ हो रही है?",
      retryHealthIssue: () =>
        "माफ़ कीजिए, मुझे स्वास्थ्य समस्या ठीक से समझ नहीं आई। कृपया एक बार फिर बताइए।",
      recommendDoctorAskDate: ({ doctorName, specText, daysText }) =>
        `इसके लिए मैं डॉ. ${doctorName}${specText} की सलाह देती हूँ। डॉ. ${doctorName} ${daysText} को उपलब्ध हैं। आप किस तारीख को अपॉइंटमेंट लेना चाहते हैं?`,
      askDate: () => "आप किस तारीख को अपॉइंटमेंट लेना चाहते हैं?",
      retryDate: () =>
        "माफ़ कीजिए, मुझे तारीख ठीक से समझ नहीं आई। कृपया कोई तारीख बताइए, जैसे कल या परसों।",
      pastDate: () =>
        "यह तारीख बीत चुकी है। कृपया आने वाली कोई तारीख बताइए, जैसे कल।",
      noSlotsWithNextDate: ({ doctorName, requestedDate, nextDate }) =>
        `माफ़ कीजिए, डॉ. ${doctorName} ${requestedDate} को उपलब्ध नहीं हैं। अगला उपलब्ध अपॉइंटमेंट ${nextDate} को है। क्या मैं उस दिन के समय देखूँ?`,
      noSlots: ({ doctorName, requestedDate }) =>
        `माफ़ कीजिए, डॉ. ${doctorName} के पास ${requestedDate} को कोई स्लॉट उपलब्ध नहीं है। कृपया कोई दूसरी तारीख चुनें।`,
      askTimeSlot: ({ doctorName, date, slots }) =>
        `डॉ. ${doctorName} ${date} को ${slots} पर उपलब्ध हैं। आप कौन सा समय पसंद करेंगे?`,
      askPeriodSlots: ({ period, slots }) =>
        `उपलब्ध ${period} स्लॉट हैं: ${slots}। आप कौन सा समय पसंद करेंगे?`,
      noPeriodSlots: ({ period, slots }) =>
        `माफ़ कीजिए, उस समय कोई स्लॉट उपलब्ध नहीं है। उपलब्ध स्लॉट हैं: ${slots}। आप कौन सा समय पसंद करेंगे?`,
      retryTimeSlot: ({ slots }) =>
        `यह समय उपलब्ध नहीं है। उपलब्ध स्लॉट हैं: ${slots}। कृपया इनमें से कोई एक समय चुनें।`,
      confirmBookingExisting: ({ name, agePart, doctorName, date, time, issuePart }) =>
        `मैं आपके अपॉइंटमेंट की जानकारी की पुष्टि करती हूँ। मरीज़ का नाम ${name}${agePart} है। आपका अपॉइंटमेंट डॉ. ${doctorName} के साथ ${date} को ${time} बजे${issuePart} के लिए है। क्या मैं यह अपॉइंटमेंट बुक कर दूँ?`,
      confirmBookingNew: ({ name, agePart, phone, doctorName, date, time, issuePart }) =>
        `मैं आपके अपॉइंटमेंट की जानकारी की पुष्टि करती हूँ। मरीज़ का नाम ${name}${agePart} है और रजिस्टर फोन नंबर ${phone} है। आपका अपॉइंटमेंट डॉ. ${doctorName} के साथ ${date} को ${time} बजे${issuePart} के लिए है। क्या मैं यह अपॉइंटमेंट बुक कर दूँ?`,
      repeatBookingConfirm: () =>
        "कृपया अपॉइंटमेंट कन्फर्म करने के लिए हाँ बोलें, या बदलाव के लिए नहीं बोलें।",
      askWhatToChange: () =>
        "ठीक है, क्या आप डॉक्टर, तारीख या समय बदलना चाहते हैं?",
      bookingSuccess: ({ namePart, date, time, doctorName }) =>
        `आपका अपॉइंटमेंट${namePart} डॉ. ${doctorName} के साथ ${date} को ${time} बजे पक्का हो गया है। क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      postActionFollowUp: () =>
        "क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?",
      postActionGoodbye: () =>
        "हैप्पी मॉर्निंग क्लिनिक में कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो। नमस्कार!",
      bookingSuccessWithCode: ({ bookingCode }) =>
        `आपका अपॉइंटमेंट सफलतापूर्वक बुक हो गया है। आपका बुकिंग रेफरेंस ${bookingCode} है। कृपया इसे नोट कर लीजिए, और आपके रजिस्टर्ड मोबाइल नंबर पर एसएमएस कन्फर्मेशन भेजा जाएगा। रीशेड्यूल या कैंसल करने के लिए इसकी ज़रूरत होगी। क्या मैं आपका बुकिंग रेफरेंस फिर से दोहराऊँ?`,
      repeatBookingCode: ({ spokenCode }) =>
        `आपका बुकिंग रेफरेंस है ${spokenCode} क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      askBookingCode: () =>
        "कृपया अपना छह अक्षरों का बुकिंग रेफरेंस बताइए।",
      askRescheduleBookingCode: () =>
        "जी बिल्कुल, मैं आपका अपॉइंटमेंट रीशेड्यूल करने में मदद कर सकती हूँ। कृपया बुकिंग के समय मिला छह अक्षरों का बुकिंग आईडी बताइए।",
      askCancelBookingCode: () =>
        "जी बिल्कुल, मैं आपका अपॉइंटमेंट कैंसल करने में मदद कर सकती हूँ। कृपया अपना छह अक्षरों का बुकिंग आईडी बताइए।",
      confirmPatientNameForBookingId: ({ patientName }) =>
        `मुझे ${patientName} के नाम का अपॉइंटमेंट मिला है। क्या यह सही है?`,
      rescheduleCurrentDetails: ({ doctorName, date, time }) =>
        `पुष्टि करने के लिए धन्यवाद। आपका मौजूदा अपॉइंटमेंट डॉ. ${doctorName} के साथ ${date} को ${time} पर है। आप कौन सी नई तारीख पसंद करेंगे?`,
      altVerifyAskPhone: () =>
        "इसके लिए माफ़ कीजिए। कृपया पुष्टि के लिए अपना रजिस्टर किया हुआ मोबाइल नंबर और पूरा नाम बताइए।",
      altVerifyAskName: () =>
        "धन्यवाद। अब कृपया अपना रजिस्टर किया हुआ पूरा नाम बताइए।",
      altVerifyFailed: () =>
        "इस बुकिंग आईडी के लिए आपकी जानकारी सत्यापित नहीं हो सकी। कृपया सहायता के लिए सीधे हैप्पी मॉर्निंग क्लिनिक स्टाफ से संपर्क करें।",
      bookingCodeNotFound: () =>
        "इस बुकिंग रेफरेंस से कोई अपॉइंटमेंट नहीं मिला। कृपया जांच कर दोबारा बताइए।",
      bookingCodeCancelled: ({ bookingCode }) =>
        `बुकिंग रेफरेंस ${bookingCode} वाला अपॉइंटमेंट पहले ही कैंसल हो चुका है। क्या मैं आपकी कोई और मदद कर सकती हूँ?`,
      confirmAppointmentOwner: ({ patientName }) =>
        `मुझे ${patientName} के नाम का अपॉइंटमेंट मिला है। क्या यह आपका अपॉइंटमेंट है?`,
      askCancellationReason: () =>
        "क्या मैं आपका अपॉइंटमेंट कैंसल करने का कारण जान सकती हूँ?",
      cancelSuccessWithCode: ({ bookingCode }) =>
        `आपका बुकिंग रेफरेंस ${bookingCode} वाला अपॉइंटमेंट सफलतापूर्वक कैंसल हो गया है। क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      rescheduleSuccessWithCode: ({ doctorName, newDate, newTime, bookingCode }) =>
        `आपका डॉ. ${doctorName} के साथ अपॉइंटमेंट ${newDate} को ${newTime} पर रीशेड्यूल हो गया है। आपका बुकिंग रेफरेंस वही है: ${bookingCode}। क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      bookingRejected: () =>
        "ठीक है, कोई अपॉइंटमेंट बुक नहीं किया गया है। हैप्पी मॉर्निंग क्लिनिक में कॉल करने के लिए धन्यवाद।",
      bookingFailed: () =>
        "माफ़ कीजिए, तकनीकी समस्या के कारण अपॉइंटमेंट बुक नहीं हो सका। कृपया सीधे क्लिनिक से संपर्क करें।",
      outOfScope: ({ pending }) =>
        pending
          ? `माफ़ कीजिए, मैं केवल हैप्पी मॉर्निंग क्लिनिक से जुड़ी जानकारी और सेवाओं में ही मदद कर सकती हूँ। क्या आप अपना अपॉइंटमेंट जारी रखना चाहेंगे? ${pending}`
          : "माफ़ कीजिए, मैं केवल हैप्पी मॉर्निंग क्लिनिक से जुड़ी जानकारी और सेवाओं में ही मदद कर सकती हूँ। क्या आप अपना अपॉइंटमेंट जारी रखना चाहेंगे?",
      outOfScopeFollowUp: ({ pending }) =>
        pending
          ? `मैं केवल हैप्पी मॉर्निंग क्लिनिक के अपॉइंटमेंट और क्लिनिक की जानकारी में मदद कर सकती हूँ। ${pending}`
          : "मैं केवल हैप्पी मॉर्निंग क्लिनिक के अपॉइंटमेंट और क्लिनिक की जानकारी में मदद कर सकती हूँ। आज मैं आपकी क्या मदद कर सकती हूँ?",
      clinicReportsPolicy: () =>
        "अगर आपके पास कोई पुरानी मेडिकल रिपोर्ट या प्रिस्क्रिप्शन है, तो कृपया डॉक्टर को दिखाने के लिए साथ ले आएँ, हालांकि पहली विज़िट के लिए यह अनिवार्य नहीं है।",
      clinicBookingForOthers: () =>
        "जी हाँ, आप किसी दूसरे व्यक्ति के लिए भी अपॉइंटमेंट बुक कर सकते हैं। बस मरीज़ का नाम, उम्र और मोबाइल नंबर बता दीजिए।",
      clinicFeeNotOnFile: ({ clinicName }) =>
        `मेरे पास अभी परामर्श शुल्क की सटीक जानकारी उपलब्ध नहीं है। कृपया सीधे ${clinicName} के रिसेप्शन पर शुल्क की पुष्टि कर लें।`,
      correctionAcknowledged: () => "ठीक है, मैंने यह जानकारी अपडेट कर दी है।",
      emergencyAdvice: () =>
        "यह मेडिकल इमरजेंसी लगती है। कृपया तुरंत भारत के आपातकालीन नंबर 112 पर कॉल करें या नजदीकी अस्पताल के इमरजेंसी विभाग में जाएँ। धन्यवाद।",
      clarifyIntent: () =>
        "कृपया बताइए आज मैं आपकी किस प्रकार मदद कर सकती हूँ — जैसे नया अपॉइंटमेंट बुक करना, तारीख बदलना, कैंसल करना, या क्लिनिक के बारे में जानकारी?",
      unsupportedLanguage: ({ requestedLanguage, supportedList }) =>
        `माफ़ कीजिए, मैं अभी ${requestedLanguage} में बात नहीं कर सकती। मैं ${supportedList} में आपकी मदद कर सकती हूँ। आप इनमें से किस भाषा में बात करना चाहेंगे?`,
      enquiryFollowUp: () =>
        "क्या मैं आपकी किसी और चीज़ में मदद कर सकती हूँ, या क्या आप अपॉइंटमेंट बुक करना चाहेंगे?",
      noApptsToReschedule: () =>
        "आपका कोई आगामी अपॉइंटमेंट नहीं है जिसे रीशेड्यूल किया जा सके। क्या आप नया अपॉइंटमेंट बुक करना चाहेंगे?",
      noApptsToCancel: () =>
        "आपका कोई आगामी अपॉइंटमेंट कैंसल करने के लिए नहीं है। आज मैं आपकी और क्या मदद कर सकती हूँ?",
      reschedulePickAppt: ({ list }) =>
        `कृपया उस अपॉइंटमेंट का नंबर बताइए जिसे आप बदलना चाहते हैं: ${list}।`,
      rescheduleAskDate: ({ doctorName }) =>
        `ठीक है, हम डॉ. ${doctorName} के साथ आपका अपॉइंटमेंट रीशेड्यूल करेंगे। आप कौन सी नई तारीख चाहते हैं?`,
      rescheduleRetryDate: () =>
        "कृपया रीशेड्यूल करने के लिए आने वाली कोई सही तारीख बताइए, जैसे कल या शुक्रवार।",
      rescheduleNoSlots: ({ date }) =>
        `माफ़ कीजिए, ${date} को कोई स्लॉट उपलब्ध नहीं है। कृपया कोई दूसरी तारीख चुनें।`,
      rescheduleAskTime: ({ date, slots }) =>
        `${date} को उपलब्ध समय हैं: ${slots}। आप कौन सा समय चाहेंगे?`,
      rescheduleRetryTime: ({ slots }) =>
        `यह समय उपलब्ध नहीं है। कृपया इनमें से कोई एक चुनें: ${slots}।`,
      rescheduleConfirm: ({ doctorName, oldDate, oldTime, newDate, newTime }) =>
        `कृपया पुष्टि करें कि डॉ. ${doctorName} के साथ ${oldDate} को ${oldTime} का आपका अपॉइंटमेंट बदलकर ${newDate} को ${newTime} कर दिया जाए। क्या मैं इसे पक्का कर दूँ?`,
      rescheduleChangeDate: () => "ठीक है, आप इसके बजाय कौन सी नई तारीख चाहेंगे?",
      rescheduleRepeatConfirm: () =>
        "कृपया रीशेड्यूल पक्का करने के लिए हाँ कहें, या दूसरी तारीख चुनने के लिए नहीं कहें।",
      rescheduleSuccess: ({ doctorName, newDate, newTime }) =>
        `डॉ. ${doctorName} के साथ आपका अपॉइंटमेंट ${newDate} को ${newTime} पर रीशेड्यूल हो गया है। क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      rescheduleConflict: () =>
        "माफ़ कीजिए, वह स्लॉट अभी बुक हो गया। कृपया कोई दूसरा उपलब्ध समय चुनें।",
      rescheduleFailed: () =>
        "माफ़ कीजिए, मैं कॉल पर आपका अपॉइंटमेंट रीशेड्यूल नहीं कर सकती। कृपया सहायता के लिए सीधे हैप्पी मॉर्निंग क्लिनिक से संपर्क करें। कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो।",
      cancelPickAppt: ({ list }) =>
        `कृपया उस अपॉइंटमेंट का नंबर बताइए जिसे आप कैंसल करना चाहते हैं: ${list}।`,
      cancelConfirm: ({ doctorName, date, time }) =>
        `कृपया पुष्टि करें कि आप डॉ. ${doctorName} के साथ ${date} को ${time} का अपॉइंटमेंट कैंसल करना चाहते हैं। क्या मैं इसे कैंसल कर दूँ?`,
      cancelNotCancelled: () =>
        "ठीक है, आपका अपॉइंटमेंट कैंसल नहीं किया गया है। क्या मैं आपकी और कोई मदद कर सकती हूँ?",
      cancelRepeatConfirm: () =>
        "कृपया कैंसल करने के लिए हाँ कहें, या अपॉइंटमेंट बनाए रखने के लिए नहीं कहें।",
      cancelSuccess: ({ doctorName, date }) =>
        `डॉ. ${doctorName} के साथ ${date} का आपका अपॉइंटमेंट कैंसल कर दिया गया है। क्या मैं क्लिनिक के बारे में आपकी कोई और मदद कर सकती हूँ?`,
      cancelFailed: () =>
        "माफ़ कीजिए, मैं कॉल पर यह अपॉइंटमेंट कैंसल नहीं कर सकती। कृपया सहायता के लिए सीधे हैप्पी मॉर्निंग क्लिनिक से संपर्क करें। कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो।",
      askSpellName: () =>
        "माफ़ कीजिए, मुझे पंजीकृत नाम स्पष्ट सुनाई नहीं दिया। कृपया अपना नाम एक-एक अक्षर करके बोलिए।",
      confirmSpelledName: ({ spelled }) =>
        `पुष्टि के लिए, क्या पंजीकृत नाम ${spelled} है? कृपया हाँ या नहीं कहें।`,
      repeatSpelledConfirm: () =>
        "अगर यह सही है तो हाँ कहें, या दोबारा बोलने के लिए नहीं कहें।",
      verificationFallback: () =>
        "माफ़ कीजिए, मैं नाम की पुष्टि नहीं कर सकी। कृपया सहायता के लिए सीधे हैप्पी मॉर्निंग क्लिनिक से संपर्क करें। कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो।",
      didntCatch: () => "माफ़ कीजिए, मुझे आपकी बात ठीक से सुनाई नहीं दी।",
      silenceReprompt: () => "हेलो, क्या आप लाइन पर हैं? मैं सुन रही हूँ।",
      silenceGoodbye: () =>
        "लगता है अभी आप बात नहीं कर पा रहे हैं। जब सुविधा हो तो कृपया दोबारा कॉल कीजिएगा। हैप्पी मॉर्निंग क्लिनिक में संपर्क करने के लिए धन्यवाद।",
      identityMismatchAskRegisteredName: ({ name }) =>
        `धन्यवाद, मैंने ${name} समझा, लेकिन यह इस मोबाइल नंबर पर पंजीकृत नाम से मेल नहीं खाता। कृपया क्लिनिक में पंजीकृत सही पूरा नाम बताइए, या बताइए कि क्या आप किसी दूसरे नंबर से पुष्टि करना चाहते हैं।`,
      identityMismatchSameName: ({ name }) =>
        `मैंने ${name} पहले ही जाँच लिया है और यह इस नंबर के पंजीकृत नाम से मेल नहीं खाता। कृपया कोई दूसरा पंजीकृत नाम बताइए या दूसरा नंबर उपयोग करें।`,
    },

    mr: {
      startProfileAskName: () =>
        "हो नक्कीच, मी अपॉइंटमेंट बुक करण्यात तुमची मदत करू शकते. पुढे जाण्यापूर्वी, आपण सर्वप्रथम तुमची प्रोफाइल तयार करूया. कृपया रुग्णाचे पूर्ण नाव सांगा.",
      askPatientName: () => "कृपया रुग्णाचे पूर्ण नाव सांगा.",
      retryPatientName: () =>
        "माफ करा, मला रुग्णाचे नाव नीट समजले नाही. कृपया रुग्णाचे पूर्ण नाव पुन्हा सांगा.",
      askPatientAge: () => "धन्यवाद. रुग्णाचे वय किती आहे?",
      askPatientAgePending: () => "रुग्णाचे वय किती आहे?",
      retryPatientAge: () =>
        "माफ करा, मला रुग्णाचे वय नीट समजले नाही. कृपया पुन्हा सांगा.",
      askPhoneSelection: () =>
        "तुम्हाला नोंदणीसाठी सध्या कॉल करत असलेला नंबर वापरायचा आहे की नवीन फोन नंबर?",
      askNewPhoneNumber: () =>
        "कृपया नोंदणी करायचा असलेला १० अंकी फोन नंबर सांगा.",
      callerPhoneUnavailable: () =>
        "तुमचा कॉलिंग नंबर ओळखता आला नाही. कृपया नोंदणी करायचा फोन नंबर सांगा.",
      confirmNewPhoneDigits: ({ digits }) =>
        `खात्री करण्यासाठी मी तुमचा नंबर पुन्हा सांगते: ${digits}. हा बरोबर आहे का?`,
      confirmCorrectedPhone: ({ digits }) =>
        `दुरुस्तीबद्दल धन्यवाद. तुमचा नंबर ${digits} आहे का?`,
      reaskPhoneSlowly: () =>
        "मला मोबाइल नंबर नीट समजला नाही. कृपया १० अंक हळूहळू, एक-एक करून सांगा.",
      askHealthIssue: () => "रुग्णाला कोणता त्रास होत आहे?",
      askHealthIssueAfterPhone: () => "धन्यवाद. रुग्णाला कोणता त्रास होत आहे?",
      retryHealthIssue: () =>
        "माफ करा, मला आरोग्याचा त्रास नीट समजला नाही. कृपया पुन्हा सांगा.",
      recommendDoctorAskDate: ({ doctorName, specText, daysText }) =>
        `यासाठी मी डॉ. ${doctorName}${specText} यांची शिफारस करते. डॉ. ${doctorName} ${daysText} उपलब्ध असतात. तुम्हाला कोणत्या तारखेला अपॉइंटमेंट हवी आहे?`,
      askDate: () => "तुम्हाला कोणत्या तारखेला अपॉइंटमेंट हवी आहे?",
      retryDate: () =>
        "माफ करा, मला तारीख नीट समजली नाही. कृपया उद्या किंवा परवा अशी एखादी तारीख सांगा.",
      pastDate: () =>
        "ही तारीख निघून गेली आहे. कृपया पुढची एखादी तारीख सांगा.",
      noSlotsWithNextDate: ({ doctorName, requestedDate, nextDate }) =>
        `माफ करा, डॉ. ${doctorName} ${requestedDate} रोजी उपलब्ध नाहीत. पुढची उपलब्ध अपॉइंटमेंट ${nextDate} रोजी आहे. त्या दिवसाच्या वेळा तपासू का?`,
      noSlots: ({ doctorName, requestedDate }) =>
        `माफ करा, डॉ. ${doctorName} यांच्याकडे ${requestedDate} रोजी वेळ उपलब्ध नाही. कृपया दुसरी तारीख निवडा.`,
      askTimeSlot: ({ doctorName, date, slots }) =>
        `डॉ. ${doctorName} ${date} रोजी ${slots} या वेळेत उपलब्ध आहेत. तुम्हाला कोणती वेळ सोयीची आहे?`,
      askPeriodSlots: ({ period, slots }) =>
        `उपलब्ध ${period} वेळा आहेत: ${slots}. तुम्हाला कोणती वेळ हवी आहे?`,
      noPeriodSlots: ({ period, slots }) =>
        `माफ करा, त्या वेळेत स्लॉट उपलब्ध नाहीत. उपलब्ध वेळा आहेत: ${slots}. कृपया यापैकी एक वेळ निवडा.`,
      retryTimeSlot: ({ slots }) =>
        `ती वेळ उपलब्ध नाही. उपलब्ध वेळा आहेत: ${slots}. कृपया यापैकी एक वेळ निवडा.`,
      confirmBookingExisting: ({ name, agePart, doctorName, date, time, issuePart }) =>
        `मी तुमच्या अपॉइंटमेंटच्या तपशिलाची खात्री करते. रुग्णाचे नाव ${name}${agePart} आहे. तुमची अपॉइंटमेंट डॉ. ${doctorName} यांच्याकडे ${date} रोजी ${time} वाजता${issuePart} साठी आहे. मी ही अपॉइंटमेंट बुक करू का?`,
      confirmBookingNew: ({ name, agePart, phone, doctorName, date, time, issuePart }) =>
        `मी तुमच्या अपॉइंटमेंटच्या तपशिलाची खात्री करते. रुग्णाचे नाव ${name}${agePart} आहे आणि नोंदणीकृत फोन नंबर ${phone} आहे. तुमची अपॉइंटमेंट डॉ. ${doctorName} यांच्याकडे ${date} रोजी ${time} वाजता${issuePart} साठी आहे. मी ही अपॉइंटमेंट बुक करू का?`,
      repeatBookingConfirm: () =>
        "कृपया अपॉइंटमेंट पक्की करण्यासाठी हो म्हणा, किंवा बदलण्यासाठी नाही म्हणा.",
      askWhatToChange: () =>
        "ठीक आहे, तुम्हाला डॉक्टर, तारीख किंवा वेळ बदलायची आहे का?",
      bookingSuccess: ({ namePart, date, time, doctorName }) =>
        `तुमची अपॉइंटमेंट${namePart} डॉ. ${doctorName} यांच्याकडे ${date} रोजी ${time} वाजता पक्की झाली आहे. क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      postActionFollowUp: () =>
        "क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?",
      postActionGoodbye: () =>
        "हॅपी मॉर्निंग क्लिनिकला कॉल केल्याबद्दल धन्यवाद. तुमचा दिवस शुभ असो. नमस्कार!",
      bookingSuccessWithCode: ({ bookingCode }) =>
        `तुमची अपॉइंटमेंट यशस्वीरित्या बुक झाली आहे. तुमचा बुकिंग रेफरन्स ${bookingCode} आहे. कृपया हा नंबर लिहून ठेवा, आणि तुमच्या नोंदणीकृत मोबाईल नंबरवर एसएमएस पाठवला जाईल. रीशेड्यूल किंवा कॅन्सल करण्यासाठी तो लागेल. मी बुकिंग रेफरन्स पुन्हा सांगू का?`,
      repeatBookingCode: ({ spokenCode }) =>
        `तुमचा बुकिंग रेफरन्स आहे ${spokenCode} क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      askBookingCode: () =>
        "कृपया तुमचा सहा अक्षरांचा बुकिंग रेफरन्स सांगा.",
      askRescheduleBookingCode: () =>
        "हो नक्कीच, मी तुमची अपॉइंटमेंट रीशेड्यूल करायला मदत करू शकते. कृपया बुकिंगच्या वेळी मिळालेला सहा अक्षरांचा बुकिंग आयडी सांगा.",
      askCancelBookingCode: () =>
        "हो नक्कीच, मी तुमची अपॉइंटमेंट कॅन्सल करायला मदत करू शकते. कृपया तुमचा सहा अक्षरांचा बुकिंग आयडी सांगा.",
      confirmPatientNameForBookingId: ({ patientName }) =>
        `मला ${patientName} यांच्या नावाची अपॉइंटमेंट सापडली आहे. हे बरोबर आहे का?`,
      rescheduleCurrentDetails: ({ doctorName, date, time }) =>
        `खात्री केल्याबद्दल धन्यवाद. तुमची सध्याची अपॉइंटमेंट डॉ. ${doctorName} यांच्याकडे ${date} रोजी ${time} वाजता आहे. तुम्हाला कोणती नवीन तारीख हवी आहे?`,
      altVerifyAskPhone: () =>
        "त्याबद्दल माफ करा. कृपया पडताळणीसाठी तुमचा नोंदणीकृत मोबाइल नंबर आणि पूर्ण नाव सांगा.",
      altVerifyAskName: () =>
        "धन्यवाद. आता कृपया तुमचे नोंदणीकृत पूर्ण नाव सांगा.",
      altVerifyFailed: () =>
        "या बुकिंग आयडीसाठी तुमची माहिती पडताळता आली नाही. कृपया मदतीसाठी थेट हॅपी मॉर्निंग क्लिनिक स्टाफशी संपर्क साधा.",
      bookingCodeNotFound: () =>
        "या बुकिंग रेफरन्सची कोणतीही अपॉइंटमेंट सापडली नाही. कृपया तपासून पुन्हा सांगा.",
      bookingCodeCancelled: ({ bookingCode }) =>
        `बुकिंग रेफरन्स ${bookingCode} असलेली अपॉइंटमेंट आधीच रद्द झाली आहे. मी तुमची आणखी काही मदत करू शकते का?`,
      confirmAppointmentOwner: ({ patientName }) =>
        `मला ${patientName} यांच्या नावाची अपॉइंटमेंट सापडली आहे. ही तुमची अपॉइंटमेंट आहे का?`,
      askCancellationReason: () =>
        "तुमची अपॉइंटमेंट रद्द करण्याचे कारण मी जाणून घेऊ शकते का?",
      cancelSuccessWithCode: ({ bookingCode }) =>
        `तुमची बुकिंग रेफरन्स ${bookingCode} असलेली अपॉइंटमेंट यशस्वीरित्या रद्द झाली आहे. क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      rescheduleSuccessWithCode: ({ doctorName, newDate, newTime, bookingCode }) =>
        `तुमची डॉ. ${doctorName} यांच्याकडील अपॉइंटमेंट ${newDate} रोजी ${newTime} वाजता रीशेड्यूल झाली आहे. तुमचा बुकिंग रेफरन्स तोच आहे: ${bookingCode}. क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      bookingRejected: () =>
        "ठीक आहे, कोणतीही अपॉइंटमेंट बुक केलेली नाही. हॅपी मॉर्निंग क्लिनिकला कॉल केल्याबद्दल धन्यवाद.",
      bookingFailed: () =>
        "माफ करा, तांत्रिक अडचणीमुळे अपॉइंटमेंट बुक होऊ शकली नाही. कृपया थेट क्लिनिकशी संपर्क साधा.",
      outOfScope: ({ pending }) =>
        pending
          ? `माफ करा, मी फक्त हॅपी मॉर्निंग क्लिनिकशी संबंधित माहिती आणि सेवांसाठीच मदत करू शकते. तुम्हाला तुमची अपॉइंटमेंट पुढे सुरू ठेवायची आहे का? ${pending}`
          : "माफ करा, मी फक्त हॅपी मॉर्निंग क्लिनिकशी संबंधित माहिती आणि सेवांसाठीच मदत करू शकते. तुम्हाला तुमची अपॉइंटमेंट पुढे सुरू ठेवायची आहे का?",
      outOfScopeFollowUp: ({ pending }) =>
        pending
          ? `मी फक्त हॅपी मॉर्निंग क्लिनिकच्या अपॉइंटमेंट आणि क्लिनिकच्या माहितीसाठी मदत करू शकते. ${pending}`
          : "मी फक्त हॅपी मॉर्निंग क्लिनिकच्या अपॉइंटमेंट आणि क्लिनिकच्या माहितीसाठी मदत करू शकते. मी तुमची काय मदत करू?",
      clinicReportsPolicy: () =>
        "तुमच्याकडे काही जुने मेडिकल रिपोर्ट्स किंवा प्रिस्क्रिप्शन असल्यास कृपया डॉक्टरांना दाखवण्यासाठी सोबत आणा, मात्र ते अनिवार्य नाही.",
      clinicBookingForOthers: () =>
        "हो नक्कीच, तुम्ही दुसऱ्या व्यक्तीसाठीही अपॉइंटमेंट बुक करू शकता. फक्त रुग्णाचे नाव, वय आणि मोबाइल नंबर सांगा.",
      clinicFeeNotOnFile: ({ clinicName }) =>
        `सध्या माझ्याकडे तपासणी शुल्काची अचूक माहिती उपलब्ध नाही. कृपया थेट ${clinicName} च्या रिसेप्शनवर फीची खात्री करा.`,
      correctionAcknowledged: () => "ठीक आहे, मी ही माहिती अपडेट केली आहे.",
      emergencyAdvice: () =>
        "ही वैद्यकीय आणीबाणी वाटते. कृपया ताबडतोब भारताच्या ११२ या आपत्कालीन क्रमांकावर कॉल करा किंवा जवळच्या रुग्णालयाच्या इमर्जन्सी विभागात जा. धन्यवाद.",
      clarifyIntent: () =>
        "कृपया सांगा मी आज तुमची कशी मदत करू शकते — जसे की नवीन अपॉइंटमेंट बुक करणे, तारीख बदलणे, रद्द करणे, किंवा क्लिनिकबद्दल माहिती?",
      unsupportedLanguage: ({ requestedLanguage, supportedList }) =>
        `माफ करा, मी सध्या ${requestedLanguage} मध्ये बोलू शकत नाही. मी ${supportedList} मध्ये तुमची मदत करू शकते. तुम्हाला कोणती भाषा सोयीची आहे?`,
      enquiryFollowUp: () =>
        "मी तुमची आणखी काही मदत करू शकते का, की तुम्हाला अपॉइंटमेंट बुक करायची आहे?",
      noApptsToReschedule: () =>
        "रीशेड्यूल करण्यासाठी तुमची कोणतीही आगामी अपॉइंटमेंट नाही. तुम्हाला नवीन अपॉइंटमेंट बुक करायची आहे का?",
      noApptsToCancel: () =>
        "रद्द करण्यासाठी तुमची कोणतीही आगामी अपॉइंटमेंट नाही. आज मी तुमची आणखी कशी मदत करू शकते?",
      reschedulePickAppt: ({ list }) =>
        `कृपया तुम्हाला बदलायच्या असलेल्या अपॉइंटमेंटचा क्रमांक सांगा: ${list}.`,
      rescheduleAskDate: ({ doctorName }) =>
        `ठीक आहे, डॉ. ${doctorName} यांच्यासोबतची तुमची अपॉइंटमेंट रीशेड्यूल करूया. तुम्हाला कोणती नवीन तारीख हवी आहे?`,
      rescheduleRetryDate: () =>
        "कृपया रीशेड्यूल करण्यासाठी पुढची योग्य तारीख सांगा, जसे की उद्या किंवा शुक्रवार.",
      rescheduleNoSlots: ({ date }) =>
        `माफ करा, ${date} रोजी कोणताही स्लॉट उपलब्ध नाही. कृपया दुसरी तारीख निवडा.`,
      rescheduleAskTime: ({ date, slots }) =>
        `${date} रोजी उपलब्ध वेळा आहेत: ${slots}. तुम्हाला कोणती वेळ हवी आहे?`,
      rescheduleRetryTime: ({ slots }) =>
        `ती वेळ उपलब्ध नाही. कृपया यापैकी एक निवडा: ${slots}.`,
      rescheduleConfirm: ({ doctorName, oldDate, oldTime, newDate, newTime }) =>
        `कृपया खात्री करा की डॉ. ${doctorName} यांच्यासोबत ${oldDate} रोजी ${oldTime} ची अपॉइंटमेंट बदलून ${newDate} रोजी ${newTime} केली जावी. मी हा बदल पक्का करू का?`,
      rescheduleChangeDate: () => "ठीक आहे, तुम्हाला त्याऐवजी कोणती नवीन तारीख हवी आहे?",
      rescheduleRepeatConfirm: () =>
        "कृपया रीशेड्यूल पक्के करण्यासाठी हो म्हणा, किंवा दुसरी तारीख निवडण्यासाठी नाही म्हणा.",
      rescheduleSuccess: ({ doctorName, newDate, newTime }) =>
        `डॉ. ${doctorName} यांच्यासोबत तुमची अपॉइंटमेंट ${newDate} रोजी ${newTime} वाजता रीशेड्यूल झाली आहे. क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      rescheduleConflict: () =>
        "माफ करा, तो स्लॉट आत्ताच बुक झाला. कृपया दुसरी उपलब्ध वेळ निवडा.",
      rescheduleFailed: () =>
        "माफ करा, मी कॉलवर तुमची अपॉइंटमेंट रीशेड्यूल करू शकत नाही. कृपया मदतीसाठी थेट हॅपी मॉर्निंग क्लिनिकशी संपर्क साधा. कॉल केल्याबद्दल धन्यवाद. तुमचा दिवस शुभ असो.",
      cancelPickAppt: ({ list }) =>
        `कृपया तुम्हाला रद्द करायच्या असलेल्या अपॉइंटमेंटचा क्रमांक सांगा: ${list}.`,
      cancelConfirm: ({ doctorName, date, time }) =>
        `कृपया खात्री करा की तुम्हाला डॉ. ${doctorName} यांच्यासोबत ${date} रोजी ${time} ची अपॉइंटमेंट रद्द करायची आहे. मी ती रद्द करू का?`,
      cancelNotCancelled: () =>
        "ठीक आहे, तुमची अपॉइंटमेंट रद्द केलेली नाही. मी तुमची आणखी काही मदत करू शकते का?",
      cancelRepeatConfirm: () =>
        "कृपया रद्द करण्यासाठी हो म्हणा, किंवा अपॉइंटमेंट ठेवण्यासाठी नाही म्हणा.",
      cancelSuccess: ({ doctorName, date }) =>
        `डॉ. ${doctorName} यांच्यासोबत ${date} ची तुमची अपॉइंटमेंट रद्द केली आहे. क्लिनिकबद्दल मी तुमची आणखी काही मदत करू शकते का?`,
      cancelFailed: () =>
        "माफ करा, मी कॉलवर ही अपॉइंटमेंट रद्द करू शकत नाही. कृपया मदतीसाठी थेट हॅपी मॉर्निंग क्लिनिकशी संपर्क साधा. कॉल केल्याबद्दल धन्यवाद. तुमचा दिवस शुभ असो.",
      askSpellName: () =>
        "माफ करा, मला नोंदणीकृत नाव स्पष्ट ऐकू आले नाही. कृपया तुमचे नाव एक-एक अक्षर करून सांगाल का?",
      confirmSpelledName: ({ spelled }) =>
        `खात्री करण्यासाठी, नोंदणीकृत नाव ${spelled} असे आहे का? कृपया हो किंवा नाही म्हणा.`,
      repeatSpelledConfirm: () =>
        "ते बरोबर असल्यास हो म्हणा, किंवा पुन्हा सांगण्यासाठी नाही म्हणा.",
      verificationFallback: () =>
        "माफ करा, मी नोंदणीकृत नावाची खात्री करू शकले नाही. कृपया मदतीसाठी थेट हॅपी मॉर्निंग क्लिनिकशी संपर्क साधा. कॉल केल्याबद्दल धन्यवाद. तुमचा दिवस शुभ असो.",
      didntCatch: () => "माफ करा, मला तुमचे बोलणे नीट ऐकू आले नाही.",
      silenceReprompt: () => "हॅलो, तुम्ही अजून लाईनवर आहात का? मी ऐकत आहे.",
      silenceGoodbye: () =>
        "कदाचित तुम्ही आत्ता बोलू शकत नसाल. सोयीस्कर असेल तेव्हा कृपया पुन्हा कॉल करा. हॅपी मॉर्निंग क्लिनिकशी संपर्क साधल्याबद्दल धन्यवाद.",
      identityMismatchAskRegisteredName: ({ name }) =>
        `धन्यवाद, मला ${name} समजले, पण हे या मोबाइल नंबरवर नोंदणीकृत नावाशी जुळत नाही. कृपया क्लिनिकमध्ये नोंदवलेले अचूक पूर्ण नाव सांगा, किंवा दुसऱ्या नंबरवरून खात्री करायची असल्यास सांगा.`,
      identityMismatchSameName: ({ name }) =>
        `मी ${name} आधीच तपासले आहे आणि ते या नंबरच्या नोंदणीकृत नावाशी जुळत नाही. कृपया वेगळे नोंदणीकृत नाव सांगा किंवा दुसरा नंबर वापरा.`,
    },
  };

  const fn = dict[lang]?.[key] || dict.en[key];
  return fn ? fn(params) : "";
}

async function resolveLocalizedPrompt(key, languageCode = "en-IN", params = {}, localizeFn = null) {
  const code = String(languageCode || "en-IN");
  if (code.startsWith("en") || code.startsWith("hi") || code.startsWith("mr")) {
    return getLocalizedPrompt(key, code, params);
  }
  const baseEnglish = getLocalizedPrompt(key, "en-IN", params);
  if (typeof localizeFn === "function" && baseEnglish) {
    return localizeFn(baseEnglish, code);
  }
  return baseEnglish;
}

const DIDNT_CATCH_VARIATIONS = {
  en: [
    "Sorry, I didn't catch that.",
    "Pardon me, I couldn't hear that clearly.",
    "Sorry, could you say that once more?",
  ],
  hi: [
    "माफ़ कीजिए, मुझे आपकी बात ठीक से सुनाई नहीं दी।",
    "क्षमा कीजिए, मैं ठीक से सुन नहीं पाई।",
    "माफ़ कीजिए, क्या आप एक बार फिर बता सकते हैं?",
  ],
  mr: [
    "माफ करा, मला तुमचे बोलणे नीट ऐकू आले नाही.",
    "क्षमस्व, मला ते स्पष्ट ऐकू आले नाही.",
    "माफ करा, तुम्ही पुन्हा एकदा सांगाल का?",
  ],
};

function pickDidntCatchPhrase(languageCode = "en-IN", lastPhrase = null) {
  const langKey = getLangKey(languageCode);
  const pool = DIDNT_CATCH_VARIATIONS[langKey] || DIDNT_CATCH_VARIATIONS.en;
  const candidates = pool.filter((p) => p !== lastPhrase);
  const list = candidates.length > 0 ? candidates : pool;
  return list[Math.floor(Math.random() * list.length)];
}

module.exports = {
  getLocalizedPrompt,
  resolveLocalizedPrompt,
  getLangKey,
  pickDidntCatchPhrase,
};
