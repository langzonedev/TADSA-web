import {assessmentDocx, clinicFormName} from './assessment-pack-model.js';

const downloadError = 'The Freedom Wheels clinic form could not be downloaded. Reload the project and try again.';

export async function freedomWheelsAssessmentFile() {
  const response = await fetch(new URL('./assets/fw-assessment-form.docx', import.meta.url));
  if (!response.ok) throw new Error(downloadError);

  const bytes = new Uint8Array(await response.arrayBuffer());
  // An offline fallback can serve the application's HTML shell with status 200.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) {
    throw new Error(downloadError);
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return {name: clinicFormName, mime: assessmentDocx, dataBase64: btoa(binary)};
}
