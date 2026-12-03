View(inferences)

write.csv(inferences, "inferences.csv", row.names = FALSE)
write.csv(playlist_detailed_info, "playlist_detailed_info.csv", row.names = FALSE)
write.csv(streaming_history, "streaming_history.csv", row.names = FALSE)
write.csv(track_detailed_info, "track_detailed_info.csv", row.names = FALSE)

jsonlite::write_json(track_detailed_info, "track_detailed_info.json")
