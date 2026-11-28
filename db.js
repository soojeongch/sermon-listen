// 폰 안 저장소(IndexedDB). sermons: 설교문, clips: 문장별 음성

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('sermon-listen', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('sermons', { keyPath: 'id' });
      req.result.createObjectStore('clips');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run(store, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const clipRange = (id) => IDBKeyRange.bound([id], [id, []]);

export const allSermons = () => run('sermons', 'readonly', (s) => s.getAll());
export const getSermon = (id) => run('sermons', 'readonly', (s) => s.get(id));
export const saveSermon = (sermon) => run('sermons', 'readwrite', (s) => s.put(sermon));
export const getClip = (id, voice, i) => run('clips', 'readonly', (s) => s.get([id, voice, i]));
export const saveClip = (id, voice, i, clip) => run('clips', 'readwrite', (s) => s.put(clip, [id, voice, i]));
export const deleteClips = (id) => run('clips', 'readwrite', (s) => s.delete(clipRange(id)));

export async function deleteSermon(id) {
  await deleteClips(id);
  await run('sermons', 'readwrite', (s) => s.delete(id));
}
