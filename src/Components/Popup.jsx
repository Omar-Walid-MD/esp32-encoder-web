import React, { useEffect } from 'react';
import { Alert } from 'react-bootstrap'

function Popup({popup,removePopup}) {

    useEffect(()=>{

        setTimeout(() => {
            removePopup(popup);
        }, 5000);
        
    },[popup,removePopup]);


    return (
        <Alert
          variant={popup.variant}
          dismissible
          className="popup"
          onClose={() => removePopup(popup)}
        >
        {popup.message}
        </Alert>
    );
}

export default Popup;