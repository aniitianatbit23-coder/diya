"""Diya on Streamlit. The app itself runs in the browser (index.html), so this page only opens it full screen."""
import os

import streamlit as st

APP = os.environ.get("DIYA_URL", "https://aniitianatbit23-coder.github.io/diya/")

st.set_page_config(page_title="Diya: a light that catches fake videos", page_icon="🪔", layout="wide", initial_sidebar_state="collapsed")
st.markdown(
    """<style>
    header[data-testid="stHeader"], footer {display: none}
    .stMainBlockContainer, .block-container {padding: 0 !important; max-width: 100% !important}
    .stMain, [data-testid="stMain"] {overflow: hidden}
    [data-testid="stVerticalBlock"] {gap: 0}
    iframe[data-testid="stIFrame"], .stIFrame iframe, iframe.stIFrame {position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh; border: 0; z-index: 10}
    </style>""",
    unsafe_allow_html=True,
)
st.iframe(APP, height=900)
