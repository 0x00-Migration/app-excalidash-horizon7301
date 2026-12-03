const { parentPort, workerData } = require("worker_threads");

if (!parentPort) throw new Error("Must be run in a worker thread");

try {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(workerData.filePath, {
    readOnly: true,
    enableForeignKeyConstraints: false,
  });

  const result = db.prepare("PRAGMA integrity_check;").get();

  db.close();
  parentPort.postMessage(result.integrity_check === "ok");
} catch (error) {
  parentPort.postMessage(false);
}
