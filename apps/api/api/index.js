/**
 * Vercel Function entry. Vercel runs the compiled API (dist/, built by `nest build`) as one function: the
 * Nest application is created once per instance and every request is handed to its Express handler.
 *
 * Differences from a long-running server, set through the project's environment variables:
 * - no WebSocket: the web app is built with NEXT_PUBLIC_REALTIME=off and refreshes chat by polling;
 * - DISABLE_BACKGROUND_JOBS=true: timed jobs do not run inside a function;
 * - STORAGE_DRIVER=db (or s3): a function has no lasting disk.
 */
const { createApp } = require('../dist/app.factory');

let handler;

function getHandler() {
  if (!handler) {
    handler = createApp()
      .then(async (app) => {
        await app.init();
        return app.getHttpAdapter().getInstance();
      })
      .catch((e) => {
        handler = undefined; // let the next request try again
        throw e;
      });
  }
  return handler;
}

module.exports = async (req, res) => {
  const express = await getHandler();
  return express(req, res);
};
