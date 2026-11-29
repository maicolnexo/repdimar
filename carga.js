const dropzoneBox = document.getElementById('dropzone-box');
const inputFiles=document.querySelectorAll(".dropzone-area input [type='file']");
const inputElement = inputFiles[0]
const dropzoneElement = inputElement.closest(".dropzone-area");

inputElement.addEventListener('change', (e)=>{
    if(inputElement.files.length){
        updateDropzoneFilelist(dropzoneElement, inputElement.files [0]);
    }
});

dropzoneElement.addEventListener("drop", (e)=>{
    e.preventDefault();
    if(e.dataTransfer.files.length){
        inputElement.files = e.dataTransfer.files;
        updateDropzoneFilelist(dropzoneElement, e.dataTransfer.files[0]);
        }
    });

    const updateDropzoneFilelist = (dropzoneElement, file) => {
        let dropzoneFileMessage = dropzoneElement.querySelector(".message");
        dropzoneFileMessage.innerHTML = `${file.size} bytes`;

    };

    dropzoneBox.addEventListener("reset", (e)=>{
        let dropzoneFileMessage = dropzoneElement.querySelector(".message");
        dropzoneFileMessage.innerHTML = `No files Selected`;
    });

    dropzoneBox.addEventListener("submit", (e)=>{
        e.preventDefault();
        const myFiled = document.getElementById("upload-file");
        console.log(myFiled.files);
    });