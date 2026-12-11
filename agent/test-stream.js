const controller = new AbortController();
setTimeout(() => controller.abort(), 5000);

async function test() {
  try {
    const response = await fetch(process.env.WT_STREAM_URL, {
      signal: controller.signal
    });

    console.log("HTTP:", response.status);
    console.log("Content-Type:", response.headers.get("content-type"));
    console.log("CORS:", response.headers.get("access-control-allow-origin"));

    const reader = response.body.getReader();
    const result = await reader.read();

    console.log("First chunk bytes:", result.value?.length);
    console.log(
      "First chunk signature:",
      result.value
        ? Buffer.from(result.value).subarray(0, 16).toString("hex")
        : "No data"
    );

    await reader.cancel();
  } catch (error) {
    console.log("Fetch error:", error.name, error.message);
  }
}

test();
