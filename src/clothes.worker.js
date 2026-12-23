// Labels every part of a photo (shirt, trousers, skin, hair...) without
// freezing the page. The model is downloaded once and cached by the browser;
// the photo itself never leaves the device.
import { AutoModel, AutoProcessor, RawImage } from '@huggingface/transformers';

const MODEL = 'Xenova/segformer_b2_clothes';
let ready;

onmessage = async ({ data: { id, data, width, height } }) => {
  try {
    ready ??= Promise.all([
      AutoProcessor.from_pretrained(MODEL),
      AutoModel.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm' }),
    ]);
    const [processor, model] = await ready;
    const { logits } = await model(await processor(new RawImage(data, width, height, 4).rgb()));
    const [, labels, h, w] = logits.dims;
    const scores = new Float32Array(logits.data);
    postMessage({ id, labels, w, h, scores }, [scores.buffer]);
  } catch (err) {
    ready = null; // a failed download can be tried again
    postMessage({ id, error: err.message });
  }
};
