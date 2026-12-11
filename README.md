# Cynth Music-Player

# DISCLAIMER
CYNTH is still in the developing stage
this is  VERSION 1 ( V1)


# INSTALLATION GUIDE

# Correct Directory
 extract Cynth and save it in Desktop
 
# install Dependencies in CMD

# Step 1:  To install Git and Node LTS:
run : winget install --id Git.Git -e --source winget && winget install --id OpenJS.NodeJS.LTS -e --source winget 
OR 
for Git : [https://git-scm.com/downloads](https://git-scm.com/downloads)
for Node LTS: [https://nodejs.org](https://nodejs.org)

# Step 2: install packages:
  run : git clone <https://github.com/bainsrinjoy1608-boop/Cynth---Music-Player->
cd cynth
npm install 

(Note: run each line one by one)

# Step 3: Set up and start jiosaavn-api
run : git clone https://github.com/sumitkolhe/jiosaavn-api.git
cd jiosaavn-api
npm install

# Step 4: open a fresh powershell terminal

# run Frontend:
1: change directory to Cynth/cynth
for ex: cd onedrive/desktop/Cynth/cynth

2: run: npm run dev -- -p 3001

# Step 5: open another fresh powershell terminal

# run Backend:
 change directory to jiosaavn-api
 for ex: onedrive/desktop/jiosaavn-api
 run: npm run dev

 # Step 6: Go back to previous terminal
  hover to Local:http://localhost:3001
  press ctrl+ left click on the link 

  # Step 7: Enjoy!!!

# FEATURES
1. AI mood recommender: 
Explore Emotional, Relax, Sad, Happy, and Chill playlists.
2. Mood tags:
Every track displays its inferred mood.
3. Queue
play songs in loop insde the queue
4. Cyron kinetic lyrics:
5. Animated, full-line lyrics with directional transitions and 3D exits.

NOTE:  run each line one by one

THANK YOU FOR CHOOSING CYNTH MUSIC
