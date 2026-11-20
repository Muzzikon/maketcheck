import {comparePair} from './compare.js';

self.onmessage = ({data}) => {
  const {requestId, revision} = data;
  try {
    const result = comparePair(data);
    self.postMessage({requestId, revision, result: {ok: true, data: result}}, [result.difference.buffer]);
  } catch {
    self.postMessage({requestId, revision, result: {ok: false, error: {code: 'COMPARE_FAILED'}}});
  }
};
