# Urban Company discovery engine (public link)

## What is inside
- `public/index.html`  the dashboard (open this page = the public link)
- `public/data/`       the 182 coded posts and the codebook
- `api/analyze.js`     the live AI tool (calls Gemini, checks every quote)
- `engine/run_batch.mjs` optional: codes all posts with Gemini and reports agreement

## Put it online (about 10 minutes)
1. Get a Gemini key: aistudio.google.com -> "Get API key". Copy it. Keep it private.
2. Go to vercel.com, click "Add New..." -> "Project" (or drag this whole folder onto the page).
3. Upload / import this folder. Do not change any settings. Click Deploy.
4. In Vercel open the project -> Settings -> Environment Variables.
   Add:  Name `GEMINI_API_KEY`   Value (your key)   -> Save.
   Optional: Name `GEMINI_MODEL` with a model name from AI Studio if the default fails.
5. Go to Deployments -> the three dots on the newest one -> Redeploy.
6. Open your link. In "Try the engine live" press "Use an example", then "Analyse this post".

## If the live tool says "AI key is not set" or "AI call failed"
- Check the key was saved (step 4) and you redeployed (step 5).
- If it says the model was not found, set GEMINI_MODEL to a current model name shown in Google AI Studio.

## Rules for the key
- Never put the key in the code, the deck, GitHub or the Evidence Log.
- Set a spending limit or quota in Google AI Studio / Cloud.
