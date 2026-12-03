"""
Transform Spotify data: one row per song into one row per hour / week. 
The spirals are built from weekly data and the segments are by hour. 

week number, hour of day, minutes listened, number of plays, artist name

input: streaming_history.json
"""

import json
import pandas as pd

#input
SRC = "data/streaming_history.json"
OUT = "data/listening_bins.json"

# less than 30 sec considered not played / skipped
MIN_SECONDS = 30    
# top artists, "other"
TOP_N = 10            

df = pd.DataFrame(json.load(open(SRC)))
df["ts"] = pd.to_datetime(df["end_time"])
df = df[df["sec_played"] >= MIN_SECONDS].copy()
df["minutes"] = df["sec_played"] / 60

#['end_time', 'artist_name', 'track_name', 'sec_played', 'ts', 'minutes','artist']

# start point: first play, start week on Monday
first_day = df["ts"].min().normalize()
first_monday = first_day - pd.Timedelta(days=first_day.weekday())
df["week"] = (df["ts"].dt.normalize() - first_monday).dt.days // 7
df["hour"] = df["ts"].dt.hour

top_artists = df.groupby("artist_name")["minutes"].sum().nlargest(TOP_N).index.tolist()
df["artist"] = df["artist_name"].where(df["artist_name"].isin(top_artists), "Other")

# key: (week, hour), value: (most played artist, minutes listened, # of tracks played)
bins = []

for (week, hour), piece in df.groupby(["week", "hour"]):
    minutes_by_artist = (piece.groupby("artist_name")["minutes"].sum()).sort_values(ascending = False)
    # named artists
    top_minutes = (piece.groupby("artist_name")["minutes"].sum()).sort_values(ascending = False)
    b = {
        "week": int(week),
        "hour": int(hour),
        "minutes": round(sum(piece["minutes"]), 1),
        "plays": int(len(piece)),
        #longest minutes listened to artist
        "artist": minutes_by_artist.index[0],
        "top_3_artists":top_minutes.index[:3].tolist()
    }
    bins.append(b)

n_weeks = int(df["week"].max()) + 1

out = {
    "meta": {
        #number of rings
        "weeks": n_weeks,
        "weekStarts": [(first_monday + pd.Timedelta(days=7 * i)).strftime("%Y-%m-%d") for i in range(n_weeks)],
        "artists": top_artists + ["Other"],
    },
    "bins": bins,
}
json.dump(out, open(OUT, "w"), separators=(",", ":"))

print(f"{len(df):,} plays kept -> {len(bins):,} bins over {n_weeks} weeks")
print("Top artists:", top_artists)
