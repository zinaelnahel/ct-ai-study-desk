// Remembers the learner's own syllabus PDF in this browser (IndexedDB). It never leaves the device.
const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('ctai-quest', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(mode, action) {
  try {
    const database = await open();
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('files', mode);
      const request = action(transaction.objectStore('files'));
      transaction.oncomplete = () => { database.close(); resolve(request.result ?? null); };
      transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
    });
  } catch {
    return null; // private mode or storage blocked: the PDF is simply not remembered
  }
}

export const rememberPdf = file => run('readwrite', store => store.put(file, 'syllabus'));
export const recallPdf = () => run('readonly', store => store.get('syllabus'));
export const forgetPdf = () => run('readwrite', store => store.delete('syllabus'));
