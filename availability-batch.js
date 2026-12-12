export const maxAvailabilityChanges = 256;
const changeFields = ['personId', 'calendarVersion', 'startDate', 'endDate', 'status', 'note'];
const statuses = new Set(['available', 'limited', 'unavailable', 'unknown']);

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function availabilityRangeError({startDate, endDate, status, note}) {
  if (!validDate(startDate) || !validDate(endDate)) return 'Enter a valid calendar date.';
  if (endDate < startDate) return 'The end date must be on or after the start date.';
  if (!statuses.has(status)) return 'Choose an availability status.';
  if (typeof note !== 'string' || note.trim().length > 500 || /[\u0000-\u001f\u007f]/.test(note)) {
    return 'Use one line of up to 500 characters for the availability note.';
  }
  return '';
}

export function availabilityBatchError(input) {
  if (!input || !Object.hasOwn(input, 'requestId') || !Array.isArray(input.changes) || Object.keys(input).length !== 2) {
    return 'Supply the request identifier and availability changes.';
  }
  if (!input.changes.length || input.changes.length > maxAvailabilityChanges) {
    return 'Save between 1 and ' + maxAvailabilityChanges + ' date ranges at a time.';
  }
  const versions = new Map();
  for (const change of input.changes) {
    if (!change || Object.keys(change).length !== changeFields.length || !changeFields.every(key => Object.hasOwn(change, key))) {
      return 'Each change needs a technician, calendar version, dates, status and note.';
    }
    if (typeof change.personId !== 'string' || !/^[a-z]+-\d+$/.test(change.personId)) return 'Choose a technician.';
    if (!Number.isSafeInteger(change.calendarVersion) || change.calendarVersion < 0 ||
        (versions.has(change.personId) && versions.get(change.personId) !== change.calendarVersion)) {
      return 'Use the same saved calendar version for each technician’s changes.';
    }
    const error = availabilityRangeError(change);
    if (error) return error;
    versions.set(change.personId, change.calendarVersion);
  }
  return '';
}
