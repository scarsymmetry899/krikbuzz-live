/**
 * In-process WebSocket hub.
 *
 * Reconnect rule: a client sends its last seq. The hub first writes every
 * stored ball with a higher seq, in order. Live balls that arrive during that
 * replay are queued, then flushed if their seq is still new. That avoids gaps
 * and duplicates when a ball is bowled while catch-up is in progress.
 */
function createHub() {
  const clients = new Set();

  function add(client) {
    clients.add(client);
  }

  function remove(client) {
    clients.delete(client);
  }

  function send(client, message) {
    if (client.ws.readyState === 1) {
      client.ws.send(JSON.stringify(message));
    }
  }

  function broadcastCommentary(matchId, message) {
    for (const client of clients) {
      if (client.matchId !== matchId) continue;
      if (client.replaying) {
        client.commentaryQueue = client.commentaryQueue || [];
        client.commentaryQueue.push(message);
        continue;
      }
      send(client, message);
    }
  }

  function broadcastMatchEvent(matchId, message) {
    for (const client of clients) {
      if (client.matchId !== matchId) continue;
      send(client, message);
    }
  }

  function broadcastPitchTag(matchId, message) {
    for (const client of clients) {
      if (client.matchId !== matchId) continue;
      send(client, message);
    }
  }

  function broadcastBall(matchId, ballMessage) {
    for (const client of clients) {
      if (client.matchId !== matchId) continue;
      if (client.replaying) {
        client.queue.push(ballMessage);
        continue;
      }
      if (ballMessage.seq <= client.lastSeq) continue;
      send(client, ballMessage);
      client.lastSeq = ballMessage.seq;
    }
  }

  function replayThenLive(client, missedBalls, commentaryForSeq) {
    client.replaying = true;
    client.queue = client.queue || [];

    const sendNext = async (index) => {
      if (client.ws.readyState !== 1) {
        client.replaying = false;
        return;
      }
      if (index < missedBalls.length) {
        const ball = missedBalls[index];
        if (ball.seq > client.lastSeq) {
          send(client, ball);
          client.lastSeq = ball.seq;
        }
        // Yield so a live ball can arrive mid-replay and land in the queue.
        setImmediate(() => {
          sendNext(index + 1).catch(() => null);
        });
        return;
      }
      const queued = client.queue;
      client.queue = [];
      client.replaying = false;
      for (const ball of queued) {
        if (ball.seq <= client.lastSeq) continue;
        send(client, ball);
        client.lastSeq = ball.seq;
      }
      if (commentaryForSeq) {
        for (const ball of missedBalls) {
          const stored = await commentaryForSeq(ball.seq);
          if (stored) {
            send(client, { type: "commentary", seq: ball.seq, text: stored.text, source: stored.source });
          }
        }
      }
      const commentary = client.commentaryQueue || [];
      client.commentaryQueue = [];
      for (const message of commentary) send(client, message);
      send(client, { type: "caught_up", seq: client.lastSeq, matchId: client.matchId });
    };

    sendNext(0).catch(() => null);
  }

  return { add, remove, send, broadcastBall, broadcastCommentary, broadcastPitchTag, broadcastMatchEvent, replayThenLive, clients };
}

module.exports = { createHub };
